"use strict";

// Six Congress Day Transport routes and all their stops come from data.js.
// BUS_STOPS is { id: { name, lat, lng } }, BUS_ROUTES is [ { id, color, title, stops: [id...] } ].
var busStops = Object.keys(BUS_STOPS).map(function (id) {
  return { id: id, name: BUS_STOPS[id].name, lat: BUS_STOPS[id].lat, lng: BUS_STOPS[id].lng };
});

function stopById(id) {
  return BUS_STOPS[id];
}

function routesForStop(stopId) {
  return BUS_ROUTES.filter(function (route) {
    return route.stops.indexOf(stopId) !== -1;
  });
}

// OSRM public demo server (free, open source). No API key.
var OSRM_URL = "https://router.project-osrm.org/route/v1/driving/";
var OSRM_TABLE_URL = "https://router.project-osrm.org/table/v1/driving/";
var OSRM_TIMEOUT_MS = 8000;

// Free place search (name to coordinates). No API key.
var PHOTON_URL = "https://photon.komoot.io/api/?limit=5&lang=en&q=";
var NOMINATIM_URL =
  "https://nominatim.openstreetmap.org/search?format=json&limit=5&addressdetails=0&q=";
var PLACE_DEBOUNCE_MS = 900;
var GEOCODE_TIMEOUT_MS = 6000;

var NOMINATIM_BIAS = "&viewbox=90.28,23.88,90.48,23.66";

var PUBLIC_HOST = "chosen-reprogram-proposal.ngrok-free.dev";

var searchId = 0;

var form = document.getElementById("search-form");
var latInput = document.getElementById("lat-input");
var lonInput = document.getElementById("lon-input");
var errorEl = document.getElementById("error");
var geoBtn = document.getElementById("geo-btn");
var geoStatus = document.getElementById("geo-status");
var liveBtn = document.getElementById("live-btn");
var shareBtn = document.getElementById("share-btn");
var shareBox = document.getElementById("share-box");
var shareLink = document.getElementById("share-link");
var copyBtn = document.getElementById("copy-btn");
var stopShareBtn = document.getElementById("stop-share-btn");
var shareStatus = document.getElementById("share-status");
var gpsText = document.getElementById("gps-text");
var placeInput = document.getElementById("place-input");
var placeList = document.getElementById("place-list");
var placeStatus = document.getElementById("place-status");
var mapsRow = document.getElementById("maps-row");
var mapsLink = document.getElementById("maps-link");
var resultSection = document.getElementById("result");
var resultName = document.getElementById("result-name");
var resultDistance = document.getElementById("result-distance");
var resultNote = document.getElementById("result-note");
var stopList = document.getElementById("stop-list");
var mapEl = document.getElementById("map");
var routeListEl = document.getElementById("route-list");
var routeStatus = document.getElementById("route-status");

var watchId = null;
var lastPosition = null;
var lastSearched = null;
var lastSearchTime = 0;

var shareId = null;
var shareTimer = null;

var placeTimer = null;
var placeId = 0;
var placeResults = [];
var placeController = null;

// Live tracking + route state.
var nearestStopId = null;
var expandedRoute = null;
var routeDirection = {}; // routeId -> "to" | "back"
var routePaths = {}; // cache: routeId_dir -> [ [lat,lng], ... ]
var routeDrawn = null; // currently drawn route id

function calculateDistance(lat1, lon1, lat2, lon2) {
  var R = 6371;
  var toRad = Math.PI / 180;
  var dLat = (lat2 - lat1) * toRad;
  var dLon = (lon2 - lon1) * toRad;
  var a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1 * toRad) * Math.cos(lat2 * toRad) *
    Math.sin(dLon / 2) * Math.sin(dLon / 2);
  var c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

function formatDistance(km) {
  if (km < 1) {
    return Math.round(km * 1000) + " m";
  }
  return km.toFixed(2) + " km";
}

/* ------------------------------ Map ------------------------------ */

var map = null;
var markers = null;
var liveLayer = null;
var routeLine = null;

function initMap() {
  if (typeof L === "undefined") {
    return;
  }

  map = L.map(mapEl).setView([23.86, 90.33], 11);

  L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom: 19,
    attribution: "&copy; OpenStreetMap contributors"
  }).addTo(map);

  markers = L.layerGroup().addTo(map);
  liveLayer = L.layerGroup().addTo(map);
}

function stopIcon(isNearest) {
  return L.divIcon({
    className: "marker-icon marker-icon--stop" + (isNearest ? " marker-icon--nearest" : ""),
    html: "<span></span>",
    iconSize: isNearest ? [22, 22] : [18, 18],
    iconAnchor: isNearest ? [11, 11] : [9, 9],
    popupAnchor: [0, -10]
  });
}

function userIcon() {
  return L.divIcon({
    className: "marker-icon marker-icon--user",
    html: "<span></span>",
    iconSize: [22, 22],
    iconAnchor: [11, 11],
    popupAnchor: [0, -12]
  });
}

function drawStopMarkers(nearestName) {
  busStops.forEach(function (stop) {
    var isNearest = nearestName && stop.name === nearestName;
    L.marker([stop.lat, stop.lng], { icon: stopIcon(isNearest), title: stop.name })
      .bindPopup(isNearest ? stop.name + "<br>Nearest stop" : stop.name)
      .addTo(markers);
  });
}

function setLivePosition(lat, lng, accuracy) {
  if (!map) {
    return;
  }

  liveLayer.clearLayers();

  if (accuracy) {
    L.circle([lat, lng], {
      radius: Math.max(accuracy, 5),
      color: "#1565c0",
      weight: 1,
      opacity: 0.5,
      fillColor: "#1565c0",
      fillOpacity: 0.12
    }).addTo(liveLayer);
  }

  L.marker([lat, lng], { icon: userIcon(), title: "You are here" })
    .bindPopup("You are here")
    .addTo(liveLayer);
}

function drawSearch(userLat, userLng, nearestStop, fit, accuracy, path) {
  if (!map) {
    return;
  }

  markers.clearLayers();
  setLivePosition(userLat, userLng, accuracy);
  drawStopMarkers(nearestStop ? nearestStop.name : null);

  if (routeLine) {
    map.removeLayer(routeLine);
    routeLine = null;
  }

  if (nearestStop) {
    var line = path && path.length > 1
      ? path
      : [[userLat, userLng], [nearestStop.lat, nearestStop.lng]];
    routeLine = L.polyline(line, {
      color: "#0b6bcb",
      weight: 4,
      opacity: 0.85
    }).addTo(map);
  }

  if (!fit) {
    return;
  }

  var bounds = L.latLngBounds([[userLat, userLng]]);
  if (nearestStop) {
    bounds.extend([nearestStop.lat, nearestStop.lng]);
  }
  map.fitBounds(bounds, { padding: [40, 40], maxZoom: 16, animate: false });
}

/* --------------------------- OSRM routing --------------------------- */

function fetchJson(url, extra) {
  var controller = typeof AbortController !== "undefined" ? new AbortController() : null;
  var timer = null;
  var options = {};
  var timeout = (extra && extra.timeout) || OSRM_TIMEOUT_MS;

  if (controller) {
    options.signal = controller.signal;
    timer = setTimeout(function () {
      controller.abort();
    }, timeout);
  }

  if (extra && extra.signal) {
    if (extra.signal.aborted) {
      if (controller) {
        controller.abort();
      }
    } else {
      extra.signal.addEventListener("abort", function () {
        if (controller) {
          controller.abort();
        }
      });
    }
  }

  return fetch(url, options)
    .then(function (response) {
      if (!response.ok) {
        throw new Error("HTTP " + response.status);
      }
      return response.json();
    })
    .then(
      function (data) {
        if (timer) {
          clearTimeout(timer);
        }
        return data;
      },
      function (error) {
        if (timer) {
          clearTimeout(timer);
        }
        throw error;
      }
    );
}

// Road distance in km from the user to EVERY stop, in one OSRM table request.
function fetchRoadDistances(userLat, userLng) {
  var parts = [userLng + "," + userLat];
  busStops.forEach(function (stop) {
    parts.push(stop.lng + "," + stop.lat);
  });

  var url = OSRM_TABLE_URL + parts.join(";") + "?sources=0&annotations=distance";

  return fetchJson(url).then(function (data) {
    var row = data && data.distances && data.distances[0];
    if (!row || row.length < busStops.length + 1) {
      throw new Error("OSRM table has no distances");
    }

    var byName = {};
    busStops.forEach(function (stop, index) {
      var meters = row[index + 1];
      byName[stop.name] = (typeof meters === "number" && isFinite(meters))
        ? meters / 1000
        : null;
    });
    return byName;
  });
}

// The real road line from the user to one stop.
function fetchRoadPath(userLat, userLng, stopLat, stopLng) {
  var url = OSRM_URL +
    userLng + "," + userLat + ";" + stopLng + "," + stopLat +
    "?overview=full&geometries=geojson";

  return fetchJson(url).then(function (data) {
    var route = data && data.routes && data.routes[0];
    var coords = route && route.geometry && route.geometry.coordinates;
    if (!coords || coords.length < 2) {
      throw new Error("OSRM route has no geometry");
    }
    return coords.map(function (c) {
      return [c[1], c[0]];
    });
  });
}

// Full road line through every stop of one route, in the chosen direction.
function fetchRoutePath(route, direction) {
  var ids = direction === "back" ? route.stops.slice().reverse() : route.stops.slice();
  var key = route.id + "_" + direction;
  if (routePaths[key]) {
    return Promise.resolve(routePaths[key]);
  }

  var coords = ids.map(function (id) {
    var s = BUS_STOPS[id];
    return s.lng + "," + s.lat;
  }).join(";");

  var url = OSRM_URL + coords + "?overview=full&geometries=geojson";

  return fetchJson(url).then(function (data) {
    var routeData = data && data.routes && data.routes[0];
    var coordsData = routeData && routeData.geometry && routeData.geometry.coordinates;
    if (!coordsData || coordsData.length < 2) {
      throw new Error("OSRM route has no geometry");
    }
    var path = coordsData.map(function (c) {
      return [c[1], c[0]];
    });
    routePaths[key] = path;
    return path;
  });
}

/* ------------------------------ Search ------------------------------ */

function searchNearestStop(userLat, userLng, fit, accuracy) {
  searchId += 1;
  var currentId = searchId;

  var stops = busStops.map(function (stop) {
    return {
      id: stop.id,
      name: stop.name,
      lat: stop.lat,
      lng: stop.lng,
      distance: calculateDistance(userLat, userLng, stop.lat, stop.lng)
    };
  });

  stops.sort(function (a, b) {
    return a.distance - b.distance;
  });

  resultName.textContent = "Checking roads...";
  resultDistance.textContent =
    "Checking the road route to all " + busStops.length + " stops.";
  resultNote.hidden = true;
  resultSection.hidden = false;
  renderStops(stops, null);

  fetchRoadDistances(userLat, userLng)
    .catch(function (error) {
      console.warn("Road distances failed:", error.message);
      return null;
    })
    .then(function (roads) {
      if (currentId !== searchId) {
        return;
      }

      var ranked = [];

      if (roads) {
        stops.forEach(function (stop) {
          var km = roads[stop.name];
          if (typeof km === "number") {
            stop.roadDistance = km;
            ranked.push(stop);
          }
        });
      }

      ranked.sort(function (a, b) {
        return a.roadDistance - b.roadDistance;
      });

      stops.forEach(function (stop) {
        if (stop.roadDistance === undefined) {
          ranked.push(stop);
        }
      });

      var nearest = ranked[0];
      if (!nearest) {
        return;
      }

      nearestStopId = nearest.id;

      resultName.textContent = nearest.name;

      if (nearest.roadDistance !== undefined) {
        resultDistance.textContent =
          "Distance: " + formatDistance(nearest.roadDistance) + " by road";
        resultNote.textContent =
          "Straight-line distance: " + formatDistance(nearest.distance) + ". The line on the map follows the road.";
        resultNote.hidden = false;
      } else {
        resultDistance.textContent =
          "Distance: " + formatDistance(nearest.distance) +
          " straight-line (road route not available)";
        resultNote.hidden = true;
      }

      var listOrder = ranked.slice().sort(function (a, b) {
        var da = a.roadDistance !== undefined ? a.roadDistance : a.distance;
        var db = b.roadDistance !== undefined ? b.roadDistance : b.distance;
        return da - db;
      });

      renderStops(listOrder, nearest.name);

      // Route info for the nearest stop.
      var rs = routesForStop(nearest.id);
      if (rs.length) {
        var routeText = "Routes: " + rs.map(function (r) { return r.id; }).join(", ") + ".";
        var posText = rs.map(function (r) {
          var pos = r.stops.indexOf(nearest.id) + 1;
          return r.id + " stop " + pos + " of " + r.stops.length + " to DSC";
        }).join(" · ");
        resultNote.textContent = (resultNote.textContent ? resultNote.textContent + " " : "") +
          routeText + " " + posText;
        resultNote.hidden = false;
      }

      return fetchRoadPath(userLat, userLng, nearest.lat, nearest.lng)
        .catch(function (error) {
          console.warn("Road line failed:", error.message);
          return null;
        })
        .then(function (path) {
          if (currentId !== searchId) {
            return;
          }
          drawSearch(userLat, userLng, nearest, fit, accuracy, path);
        });
    });
}

function renderStops(stops, nearestName) {
  stopList.innerHTML = "";

  stops.forEach(function (stop) {
    var li = document.createElement("li");
    li.className = "stop";
    if (nearestName && stop.name === nearestName) {
      li.classList.add("stop--nearest");
    }

    var nameWrap = document.createElement("span");
    nameWrap.className = "stop__name";

    var dot = document.createElement("span");
    dot.className = "stop__dot";
    dot.setAttribute("aria-hidden", "true");

    var name = document.createElement("span");
    name.textContent = stop.name;

    nameWrap.appendChild(dot);
    nameWrap.appendChild(name);

    // Route badges for this stop.
    var stopObj = busStops.filter(function (s) { return s.name === stop.name; })[0];
    var rs = stopObj ? routesForStop(stopObj.id) : [];
    if (rs.length) {
      var badges = document.createElement("span");
      badges.className = "stop__routes";
      rs.forEach(function (r) {
        var b = document.createElement("span");
        b.className = "route-badge";
        b.textContent = r.id;
        b.style.background = r.color;
        badges.appendChild(b);
      });
      nameWrap.appendChild(badges);
    }

    li.appendChild(nameWrap);

    if (stop.roadDistance !== undefined) {
      var roadDist = document.createElement("span");
      roadDist.className = "stop__distance";
      roadDist.textContent = formatDistance(stop.roadDistance);
      roadDist.title = "Distance by road";
      li.appendChild(roadDist);
    } else if (stop.distance !== undefined) {
      var dist = document.createElement("span");
      dist.className = "stop__distance";
      dist.textContent = formatDistance(stop.distance);
      dist.title = "Straight-line distance";
      li.appendChild(dist);
    }

    stopList.appendChild(li);
  });
}

function showError(message) {
  errorEl.textContent = message;
  errorEl.hidden = false;
}

function clearError() {
  errorEl.textContent = "";
  errorEl.hidden = true;
  latInput.removeAttribute("aria-invalid");
  lonInput.removeAttribute("aria-invalid");
}

function setStatus(message) {
  geoStatus.textContent = message;
}

function setShareStatus(message) {
  shareStatus.textContent = message;
}

function parseCoordinate(value, min, max) {
  if (value.trim() === "") {
    return null;
  }
  var num = Number(value);
  if (!isFinite(num) || num < min || num > max) {
    return null;
  }
  return num;
}

/* --------------------------- GPS position --------------------------- */

function accuracyMessage(accuracy) {
  if (accuracy === null) {
    return "GPS accuracy: unknown.";
  }

  var m = Math.round(accuracy);
  if (m <= 20) {
    return "GPS accuracy: ±" + m + " m (good).";
  }
  if (m <= 60) {
    return "GPS accuracy: ±" + m + " m (ok).";
  }

  return "GPS accuracy: ±" + m + " m (weak). Go outside and turn on precise location on your phone.";
}

function handlePosition(position, alwaysFit) {
  var lat = position.coords.latitude;
  var lng = position.coords.longitude;
  var accuracy = typeof position.coords.accuracy === "number" ? position.coords.accuracy : null;

  lastPosition = { lat: lat, lng: lng, accuracy: accuracy };

  latInput.value = lat.toFixed(5);
  lonInput.value = lng.toFixed(5);
  latInput.removeAttribute("aria-invalid");
  lonInput.removeAttribute("aria-invalid");

  gpsText.textContent = accuracyMessage(accuracy);
  gpsText.hidden = false;

  var first = !lastSearched;
  var moved = first ||
    calculateDistance(lastSearched.lat, lastSearched.lng, lat, lng) * 1000 >= 50;

  var enoughTime = Date.now() - lastSearchTime >= 3000;

  if (alwaysFit || (moved && (first || enoughTime))) {
    lastSearched = { lat: lat, lng: lng };
    lastSearchTime = Date.now();
    searchNearestStop(lat, lng, alwaysFit || first, accuracy);
  } else {
    setLivePosition(lat, lng, accuracy);
  }
}

function startLiveTracking() {
  if (!("geolocation" in navigator)) {
    showError("Your browser does not support geolocation.");
    return;
  }

  if (!window.isSecureContext) {
    showError("Geolocation needs HTTPS or localhost. Open the ngrok HTTPS link.");
    return;
  }

  if (watchId !== null) {
    return;
  }

  liveBtn.setAttribute("aria-pressed", "true");
  liveBtn.textContent = "⏹ Stop live tracking";
  setStatus("Live tracking on. Waiting for the first fix...");

  watchId = navigator.geolocation.watchPosition(
    function (position) {
      handlePosition(position, false);
      setStatus("Live tracking on. Your dot moves on the map.");
    },
    function (error) {
      if (error.code === 1) {
        showError("You blocked location access. Allow it in the browser, then try again.");
        stopLiveTracking();
      } else if (error.code === 3) {
        setStatus("GPS is slow. Go outside and keep this page open.");
      } else {
        setStatus("GPS signal lost. Waiting for a new fix...");
      }
    },
    { enableHighAccuracy: true, maximumAge: 0, timeout: 25000 }
  );
}

function stopLiveTracking() {
  if (watchId !== null) {
    navigator.geolocation.clearWatch(watchId);
    watchId = null;
  }
  liveBtn.setAttribute("aria-pressed", "false");
  liveBtn.textContent = "📡 Live tracking";
  setStatus("");
}

/* ----------------------------- Sharing ----------------------------- */

function shareOrigin() {
  var host = window.location.hostname;
  if (!host || host === "localhost" || host === "127.0.0.1") {
    return "https://" + PUBLIC_HOST;
  }
  return window.location.origin;
}

function sendPosition() {
  if (!shareId || !lastPosition) {
    return;
  }

  fetch("/api/location/" + shareId, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      lat: lastPosition.lat,
      lng: lastPosition.lng,
      accuracy: lastPosition.accuracy
    })
  }).catch(function (error) {
    console.warn("Share update failed:", error.message);
  });
}

function updateShareStatus() {
  if (!shareId) {
    setShareStatus("");
    return;
  }

  if (lastPosition) {
    setShareStatus("Sharing. The link updates every 3 seconds.");
  } else {
    setShareStatus("Waiting for your location. Allow location access.");
  }
}

function startSharing() {
  clearError();

  if (shareId) {
    shareBox.hidden = false;
    return;
  }

  if (typeof fetch !== "function") {
    showError("This browser cannot share the location.");
    return;
  }

  shareBtn.disabled = true;
  shareBtn.textContent = "Creating link...";

  fetch("/api/share", { method: "POST" })
    .then(function (response) {
      if (!response.ok) {
        throw new Error("share status " + response.status);
      }
      return response.json();
    })
    .then(function (data) {
      shareId = data.id;
      shareLink.value = shareOrigin() + "/view.html?s=" + shareId;
      shareBox.hidden = false;

      if (watchId === null) {
        startLiveTracking();
      }
      if (lastPosition) {
        sendPosition();
      }
      shareTimer = setInterval(sendPosition, 3000);
      updateShareStatus();
    })
    .catch(function (error) {
      console.warn("Share failed:", error.message);
      showError("Could not create the share link. Is the Node server running?");
    })
    .then(function () {
      shareBtn.disabled = false;
      shareBtn.textContent = "🔗 Share location";
    });
}

function stopSharing() {
  if (shareTimer) {
    clearInterval(shareTimer);
    shareTimer = null;
  }

  if (shareId) {
    var oldId = shareId;
    shareId = null;
    fetch("/api/location/" + oldId, { method: "DELETE" }).catch(function () {});
  }

  shareBox.hidden = true;
  shareLink.value = "";
  setShareStatus("");
}

/* --------------------------- Place search --------------------------- */

function placeLabel(props) {
  var parts = [];
  var keys = ["name", "street", "district", "city", "county", "state", "country"];

  keys.forEach(function (key) {
    var value = props && props[key];
    if (value && parts.indexOf(value) === -1) {
      parts.push(value);
    }
  });

  return parts.slice(0, 3).join(", ") || "Unknown place";
}

function shortName(name) {
  if (!name) {
    return "Unknown place";
  }
  return name.split(",").slice(0, 3).join(",").trim();
}

function fetchGooglePlaces(query, options) {
  return fetchJson("/api/geocode?q=" + encodeURIComponent(query), options).then(function (data) {
    var places = (data && data.places) || [];
    return places.map(function (place) {
      return {
        lat: Number(place.lat),
        lng: Number(place.lng),
        label: shortName(place.label)
      };
    }).filter(function (place) {
      return isFinite(place.lat) && isFinite(place.lng);
    });
  });
}

function fetchNominatim(query, options) {
  var url = NOMINATIM_URL + encodeURIComponent(query) + NOMINATIM_BIAS;
  return fetchJson(url, options).then(function (data) {
    var list = Array.isArray(data) ? data : [];
    return list.map(function (row) {
      return {
        lat: Number(row.lat),
        lng: Number(row.lon),
        label: shortName(row.display_name)
      };
    }).filter(function (place) {
      return isFinite(place.lat) && isFinite(place.lng);
    });
  });
}

function fetchPhoton(query, options) {
  var url = PHOTON_URL + encodeURIComponent(query) + "&lat=23.76&lon=90.36";
  return fetchJson(url, options).then(function (data) {
    var features = (data && data.features) || [];
    return features.map(function (feature) {
      var props = feature.properties || {};
      var parts = [];
      [props.name, props.street, props.district, props.city, props.state, props.country]
        .forEach(function (part) {
          if (part && parts.indexOf(part) === -1) {
            parts.push(part);
          }
        });

      return {
        lat: feature.geometry.coordinates[1],
        lng: feature.geometry.coordinates[0],
        label: shortName(parts.join(", "))
      };
    });
  });
}

function placeVariants(query) {
  var variants = [query];

  var swapped = query.replace(/z/gi, "\u0000").replace(/j/gi, "z").replace(/\u0000/g, "j");
  if (swapped !== query) {
    variants.push(swapped);
  }

  var plain = query
    .replace(/\b(east|west|north|south|old|new)\b/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (plain && variants.indexOf(plain) === -1) {
    variants.push(plain);
  }

  var plainSwapped = plain.replace(/z/gi, "\u0000").replace(/j/gi, "z").replace(/\u0000/g, "j");
  if (plainSwapped && variants.indexOf(plainSwapped) === -1) {
    variants.push(plainSwapped);
  }

  return variants.slice(0, 4);
}

function parseCoordinates(text) {
  var match;

  match = text.match(/!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/);
  if (match) {
    return { lat: Number(match[1]), lng: Number(match[2]) };
  }

  match = text.match(/@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/);
  if (match) {
    return { lat: Number(match[1]), lng: Number(match[2]) };
  }

  match = text.match(/(?:q|query|ll|center|destination)=(-?\d+(?:\.\d+)?)(?:,|%2C)(-?\d+(?:\.\d+)?)/i);
  if (match) {
    return { lat: Number(match[1]), lng: Number(match[2]) };
  }

  match = text.match(/^\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*$/);
  if (match) {
    return { lat: Number(match[1]), lng: Number(match[2]) };
  }

  return null;
}

function rankPlaces(places) {
  var near = [];
  var far = [];

  places.forEach(function (place) {
    place.away = calculateDistance(23.76, 90.36, place.lat, place.lng);
    if (place.away <= 150) {
      near.push(place);
    } else {
      far.push(place);
    }
  });

  return near.length ? near.concat(far) : places;
}

function showMapsLink(text) {
  mapsLink.href =
    "https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent(text);
  mapsRow.hidden = false;
}

function hideMapsLink() {
  mapsRow.hidden = true;
}

function geocodePlace(query) {
  if (placeController) {
    placeController.abort();
  }
  placeController = typeof AbortController !== "undefined" ? new AbortController() : null;

  var options = {
    signal: placeController ? placeController.signal : null,
    timeout: GEOCODE_TIMEOUT_MS
  };

  var variants = placeVariants(query);
  var deadline = Date.now() + 8000;

  function tryVariant(index) {
    if (index >= variants.length || Date.now() > deadline) {
      return Promise.resolve([]);
    }

    var text = variants[index];

    return fetchGooglePlaces(text, options)
      .catch(function () {
        return [];
      })
      .then(function (places) {
        if (places.length) {
          return places;
        }
        return fetchPhoton(text, options).catch(function () {
          return [];
        });
      })
      .then(function (places) {
        if (places.length) {
          return places;
        }
        return fetchNominatim(text, options).catch(function () {
          return [];
        });
      })
      .then(function (places) {
        if (places.length) {
          return places;
        }
        if (options.signal && options.signal.aborted) {
          return [];
        }
        return tryVariant(index + 1);
      });
  }

  return tryVariant(0).then(rankPlaces);
}

function hidePlaces() {
  placeResults = [];
  placeList.innerHTML = "";
  placeList.hidden = true;
}

function renderPlaces(places) {
  placeResults = places;
  placeList.innerHTML = "";

  // Stop-name matches come first, so a typed stop name is one tap away.
  var query = placeInput.value.trim().toLowerCase();
  if (query.length >= 3) {
    var matches = busStops.filter(function (stop) {
      return stop.name.toLowerCase().indexOf(query) !== -1;
    });
    matches.forEach(function (stop) {
      var li = document.createElement("li");
      var button = document.createElement("button");
      button.type = "button";
      button.className = "places__item places__item--stop";
      var rs = routesForStop(stop.id);
      button.textContent = "🚏 " + stop.name + (rs.length ? " — " + rs.map(function (r) { return r.id; }).join(", ") : "");
      button.addEventListener("click", function () {
        applyStop(stop);
      });
      li.appendChild(button);
      placeList.appendChild(li);
    });
  }

  places.forEach(function (place) {
    var li = document.createElement("li");
    var button = document.createElement("button");
    button.type = "button";
    button.className = "places__item";
    button.textContent = place.label;
    button.addEventListener("click", function () {
      applyPlace(place, true);
    });
    li.appendChild(button);
    placeList.appendChild(li);
  });

  placeList.hidden = false;
}

function applyStop(stop) {
  placeInput.value = stop.name;
  hidePlaces();
  placeStatus.textContent = "Showing stop " + stop.name + ".";
  highlightRouteStop(stop.id);
}

function highlightRouteStop(stopId) {
  // Expand the first route that serves this stop and draw it.
  var rs = routesForStop(stopId);
  if (!rs.length) {
    return;
  }
  var route = rs[0];
  if (expandedRoute !== route.id) {
    toggleRoute(route.id);
  }
  if (routeDirection[route.id] === undefined) {
    routeDirection[route.id] = "to";
  }
  drawRoute(route.id, routeDirection[route.id]).catch(function () {});
  // Scroll the route card into view.
  var card = document.querySelector('.route[data-id="' + route.id + '"]');
  if (card) {
    card.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }
}

function applyPlace(place, fromClick) {
  if (fromClick) {
    placeInput.value = place.label;
    hidePlaces();
  }

  latInput.value = place.lat.toFixed(5);
  lonInput.value = place.lng.toFixed(5);
  lastSearched = { lat: place.lat, lng: place.lng };
  lastSearchTime = Date.now();

  searchNearestStop(place.lat, place.lng, true, null);
}

function searchPlace(query) {
  placeId += 1;
  var currentId = placeId;
  placeStatus.textContent = "Searching the place...";
  hideMapsLink();

  var coords = parseCoordinates(query);
  if (coords && coords.lat >= -90 && coords.lat <= 90 && coords.lng >= -180 && coords.lng <= 180) {
    placeStatus.textContent =
      "Using coordinates " + coords.lat + ", " + coords.lng + ".";
    applyPlace(coords, false);
    return Promise.resolve();
  }

  return geocodePlace(query).then(function (places) {
    if (currentId !== placeId) {
      return;
    }

    if (!places.length) {
      placeStatus.textContent =
        "No place found for " + query + ". Check the spelling, or find it on Google Maps.";
      showMapsLink(query);
      hidePlaces();
      return;
    }

    placeStatus.textContent = "Showing the nearest stop for " + places[0].label + ".";
    renderPlaces(places);
    applyPlace(places[0], false);
  });
}

/* --------------------------- Route cards --------------------------- */

function renderRoutes() {
  if (!routeListEl) {
    return;
  }
  routeListEl.innerHTML = "";

  BUS_ROUTES.forEach(function (route) {
    if (routeDirection[route.id] === undefined) {
      routeDirection[route.id] = "to";
    }

    var card = document.createElement("article");
    card.className = "route";
    card.setAttribute("data-id", route.id);

    var head = document.createElement("button");
    head.type = "button";
    head.className = "route__head";
    head.setAttribute("aria-expanded", "false");

    var idBadge = document.createElement("span");
    idBadge.className = "route__id";
    idBadge.textContent = route.id;
    idBadge.style.background = route.color;

    var name = document.createElement("span");
    name.className = "route__name";
    name.textContent = route.title;

    var count = document.createElement("span");
    count.className = "route__count";
    count.textContent = route.stops.length + " stops";

    head.appendChild(idBadge);
    head.appendChild(name);
    head.appendChild(count);

    head.addEventListener("click", function () {
      toggleRoute(route.id);
    });

    var body = document.createElement("div");
    body.className = "route__body";
    body.hidden = true;

    var dirs = document.createElement("div");
    dirs.className = "route__dirs";

    var toBtn = document.createElement("button");
    toBtn.type = "button";
    toBtn.className = "route__dir";
    toBtn.textContent = "To DSC";
    toBtn.addEventListener("click", function () {
      setRouteDirection(route.id, "to");
    });

    var backBtn = document.createElement("button");
    backBtn.type = "button";
    backBtn.className = "route__dir";
    backBtn.textContent = "From DSC";
    backBtn.addEventListener("click", function () {
      setRouteDirection(route.id, "back");
    });

    var mapBtn = document.createElement("button");
    mapBtn.type = "button";
    mapBtn.className = "route__map";
    mapBtn.textContent = "Show on map";
    mapBtn.addEventListener("click", function () {
      drawRoute(route.id, routeDirection[route.id]).catch(function (error) {
        console.warn("Route draw failed:", error.message);
      });
    });

    dirs.appendChild(toBtn);
    dirs.appendChild(backBtn);
    dirs.appendChild(mapBtn);

    var list = document.createElement("ol");
    list.className = "route__stops";

    body.appendChild(dirs);
    body.appendChild(list);

    card.appendChild(head);
    card.appendChild(body);

    routeListEl.appendChild(card);
  });

  updateRouteButtons();
}

function toggleRoute(routeId) {
  var card = document.querySelector('.route[data-id="' + routeId + '"]');
  if (!card) {
    return;
  }
  var body = card.querySelector(".route__body");
  var head = card.querySelector(".route__head");
  var willOpen = body.hidden;
  body.hidden = !willOpen;
  head.setAttribute("aria-expanded", willOpen ? "true" : "false");
  if (willOpen) {
    expandedRoute = routeId;
    renderRouteStops(routeId);
  } else if (expandedRoute === routeId) {
    expandedRoute = null;
  }
}

function setRouteDirection(routeId, direction) {
  routeDirection[routeId] = direction;
  updateRouteButtons();
  if (expandedRoute === routeId) {
    renderRouteStops(routeId);
  }
}

function updateRouteButtons() {
  BUS_ROUTES.forEach(function (route) {
    var card = document.querySelector('.route[data-id="' + route.id + '"]');
    if (!card) {
      return;
    }
    var dir = routeDirection[route.id] || "to";
    var toBtn = card.querySelector(".route__dir:nth-child(1)");
    var backBtn = card.querySelector(".route__dir:nth-child(2)");
    if (toBtn) {
      toBtn.classList.toggle("is-active", dir === "to");
    }
    if (backBtn) {
      backBtn.classList.toggle("is-active", dir === "back");
    }
  });
}

function renderRouteStops(routeId) {
  var route = BUS_ROUTES.filter(function (r) { return r.id === routeId; })[0];
  if (!route) {
    return;
  }
  var card = document.querySelector('.route[data-id="' + routeId + '"]');
  if (!card) {
    return;
  }
  var list = card.querySelector(".route__stops");
  list.innerHTML = "";

  var ids = (routeDirection[routeId] === "back")
    ? route.stops.slice().reverse()
    : route.stops.slice();

  ids.forEach(function (id, index) {
    var stop = BUS_STOPS[id];
    var li = document.createElement("li");
    li.className = "route__stop";
    if (id === nearestStopId) {
      li.classList.add("route__stop--you");
    }
    if (id === route.stops[route.stops.length - 1]) {
      li.classList.add("route__stop--dest");
    }

    var num = document.createElement("span");
    num.className = "route__stop-num";
    num.textContent = (index + 1) + ".";

    var name = document.createElement("span");
    name.className = "route__stop-name";
    name.textContent = stop.name;

    li.appendChild(num);
    li.appendChild(name);

    if (id === nearestStopId) {
      var you = document.createElement("span");
      you.className = "route__stop-you";
      you.textContent = "Your stop";
      li.appendChild(you);
    }

    if (id === route.stops[route.stops.length - 1]) {
      var dest = document.createElement("span");
      dest.className = "route__stop-dest";
      dest.textContent = "Destination";
      li.appendChild(dest);
    }

    list.appendChild(li);
  });
}

function drawRoute(routeId, direction) {
  if (!map) {
    return Promise.resolve();
  }
  var route = BUS_ROUTES.filter(function (r) { return r.id === routeId; })[0];
  if (!route) {
    return Promise.resolve();
  }

  routeStatus.textContent = "Drawing " + route.id + " on the map...";

  return fetchRoutePath(route, direction || "to")
    .then(function (path) {
      // Remove previous route line.
      if (routeLine) {
        map.removeLayer(routeLine);
        routeLine = null;
      }
      markers.clearLayers();
      drawStopMarkers(null);
      busStops.forEach(function (stop) {
        // keep markers light: only route stops
      });

      routeLine = L.polyline(path, {
        color: route.color,
        weight: 5,
        opacity: 0.9
      }).addTo(map);

      // Mark route stops.
      var ids = (direction === "back") ? route.stops.slice().reverse() : route.stops.slice();
      ids.forEach(function (id) {
        var s = BUS_STOPS[id];
        L.circleMarker([s.lat, s.lng], {
          radius: id === ids[ids.length - 1] ? 7 : 5,
          color: route.color,
          weight: 2,
          fillColor: "#ffffff",
          fillOpacity: 1
        }).bindPopup(s.name).addTo(markers);
      });

      var bounds = L.latLngBounds(path);
      map.fitBounds(bounds, { padding: [40, 40], maxZoom: 15, animate: false });
      routeStatus.textContent = route.id + " drawn on the map. " + ids.length + " stops.";
      routeDrawn = routeId;
    })
    .catch(function (error) {
      routeStatus.textContent = "Could not draw " + route.id + ". Try again.";
      throw error;
    });
}

/* ------------------------------ Events ------------------------------ */

placeInput.addEventListener("input", function () {
  clearError();
  var query = placeInput.value.trim();

  if (placeTimer) {
    clearTimeout(placeTimer);
    placeTimer = null;
  }

  if (query.length < 3) {
    hidePlaces();
    placeStatus.textContent = "";
    return;
  }

  placeTimer = setTimeout(function () {
    searchPlace(query);
  }, PLACE_DEBOUNCE_MS);
});

form.addEventListener("submit", function (event) {
  event.preventDefault();
  clearError();

  var query = placeInput.value.trim();

  if (query.length >= 3) {
    if (placeTimer) {
      clearTimeout(placeTimer);
      placeTimer = null;
    }
    searchPlace(query);
    return;
  }

  if (query.length > 0) {
    showError("Type at least 3 letters of a place name.");
    placeInput.focus();
    return;
  }

  var lat = parseCoordinate(latInput.value, -90, 90);
  var lon = parseCoordinate(lonInput.value, -180, 180);

  if (lat === null || lon === null) {
    showError("Type a place name, or press Live location to use your GPS.");
    placeInput.focus();
    return;
  }

  lastSearched = { lat: lat, lng: lon };
  lastSearchTime = Date.now();
  var accuracy = lastPosition ? lastPosition.accuracy : null;
  searchNearestStop(lat, lon, true, accuracy);
});

function getUserLocation() {
  clearError();

  if (!("geolocation" in navigator)) {
    showError("Your browser does not support geolocation.");
    return;
  }

  if (!window.isSecureContext) {
    showError("Geolocation needs HTTPS or localhost. Open the ngrok HTTPS link.");
    return;
  }

  geoBtn.disabled = true;
  geoBtn.textContent = "⏳ Finding location...";
  setStatus("Waiting for your browser to allow location access...");

  var done = function (position) {
    handlePosition(position, true);

    setStatus("Location found (" +
      position.coords.latitude.toFixed(4) + ", " +
      position.coords.longitude.toFixed(4) + ").");
    geoBtn.textContent = "📍 Get My Location";
    geoBtn.disabled = false;
  };

  var failed = function (error) {
    var messages = {
      1: "You blocked location access. Allow it in the browser, then try again.",
      2: "Your location is not available now. Try again.",
      3: "The location request took too long. Try again."
    };
    showError(messages[error.code] || "Location not found. Please allow location access.");
    setStatus("");
    geoBtn.textContent = "📍 Get My Location";
    geoBtn.disabled = false;
  };

  navigator.geolocation.getCurrentPosition(done, function (error) {
    if (error.code !== 3) {
      failed(error);
      return;
    }

    setStatus("GPS is slow. Trying a faster network position...");
    navigator.geolocation.getCurrentPosition(done, failed, {
      enableHighAccuracy: false,
      timeout: 20000,
      maximumAge: 60000
    });
  }, { enableHighAccuracy: true, timeout: 25000, maximumAge: 0 });
}

geoBtn.addEventListener("click", getUserLocation);

liveBtn.addEventListener("click", function () {
  clearError();
  if (watchId === null) {
    startLiveTracking();
  } else {
    stopLiveTracking();
  }
});

shareBtn.addEventListener("click", startSharing);
stopShareBtn.addEventListener("click", stopSharing);

copyBtn.addEventListener("click", function () {
  var text = shareLink.value;
  if (!text) {
    return;
  }

  function useManualSelect() {
    shareLink.focus();
    shareLink.select();
    setShareStatus("Press Ctrl+C to copy the link.");
  }

  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(text)
      .then(function () {
        setShareStatus("Link copied. Send it to another person.");
      })
      .catch(useManualSelect);
  } else {
    useManualSelect();
  }
});

// Start the map and show all stops.
initMap();
if (markers) {
  drawStopMarkers();
}
renderStops(busStops, null);
renderRoutes();

if (!("geolocation" in navigator)) {
  liveBtn.disabled = true;
  geoBtn.disabled = true;
}
