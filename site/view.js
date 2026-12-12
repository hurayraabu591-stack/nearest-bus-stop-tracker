"use strict";

// Page for another person. It reads a share id from ?s=... and polls the server.
var mapEl = document.getElementById("map");
var statusEl = document.getElementById("view-status");
var detailEl = document.getElementById("view-detail");

var shareId = new URLSearchParams(window.location.search).get("s");

var map = L.map(mapEl).setView([23.76, 90.36], 12);

L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
  maxZoom: 19,
  attribution: "&copy; OpenStreetMap contributors"
}).addTo(map);

var trail = L.polyline([], { color: "#1565c0", weight: 4, opacity: 0.55 }).addTo(map);
var marker = null;
var circle = null;
var firstFix = true;

function personIcon() {
  return L.divIcon({
    className: "marker-icon marker-icon--user",
    html: "<span></span>",
    iconSize: [22, 22],
    iconAnchor: [11, 11]
  });
}

function statusForAge(ageMs) {
  var sec = Math.round(ageMs / 1000);
  if (sec <= 10) {
    return "Live now";
  }
  if (sec < 60) {
    return "Last update " + sec + " s ago";
  }
  return "Last update " + Math.round(sec / 60) + " min ago";
}

function draw(data) {
  var pos = [data.lat, data.lng];
  var radius = Math.max(data.accuracy || 0, 5);

  if (marker) {
    marker.setLatLng(pos);
  } else {
    marker = L.marker(pos, { icon: personIcon(), title: "Live location" })
      .bindPopup("This person is here")
      .addTo(map);
  }

  if (circle) {
    circle.setLatLng(pos).setRadius(radius);
  } else {
    circle = L.circle(pos, {
      radius: radius,
      color: "#1565c0",
      weight: 1,
      opacity: 0.5,
      fillColor: "#1565c0",
      fillOpacity: 0.12
    }).addTo(map);
  }

  trail.addLatLng(pos);

  statusEl.textContent = statusForAge(data.ageMs);
  statusEl.classList.toggle("viewer__status--live", data.ageMs <= 10000);

  var accuracy = data.accuracy
    ? "Accuracy ±" + Math.round(data.accuracy) + " m"
    : "Accuracy unknown";
  detailEl.textContent = accuracy + " · " +
    data.lat.toFixed(5) + ", " + data.lng.toFixed(5);

  if (firstFix) {
    map.setView(pos, 16, { animate: false });
    firstFix = false;
  } else {
    map.panTo(pos, { animate: false });
  }
}

function poll() {
  if (!shareId) {
    return;
  }

  fetch("api/location/" + encodeURIComponent(shareId), { cache: "no-store" })
    .then(function (response) {
      if (response.status === 404) {
        return null;
      }
      if (!response.ok) {
        throw new Error("HTTP " + response.status);
      }
      return response.json();
    })
    .then(function (data) {
      if (!data) {
        statusEl.textContent = "Waiting for the first update...";
        statusEl.classList.remove("viewer__status--live");
        return;
      }
      draw(data);
    })
    .catch(function (error) {
      statusEl.textContent = "The server is not answering. Try again.";
      statusEl.classList.remove("viewer__status--live");
      console.warn("Poll failed:", error.message);
    });
}

if (!shareId) {
  statusEl.textContent = "This link has no share id.";
} else {
  poll();
  setInterval(poll, 3000);
}
