"use strict";

// All stops of the six Congress Day Transport routes to Daffodil Smart City.
// Every route below is written in the DSC-bound order.
// Coordinates are WGS84, taken from OpenStreetMap places.
var BUS_STOPS = {
  "soh": { name: "Dhanmondi - Sobhanbag", lat: 23.7485, lng: 90.3735 },
  "shyamoli": { name: "Shyamoli Square", lat: 23.77444, lng: 90.3654 },
  "technical": { name: "Technical Mor", lat: 23.78186, lng: 90.35138 },
  "mazar": { name: "Mazar Road, Gabtoli", lat: 23.78358, lng: 90.34748 },
  "konabari": { name: "Konabari Bus Stop", lat: 23.79506, lng: 90.34828 },
  "eastern": { name: "Eastern Housing Rup Nogor", lat: 23.82732, lng: 90.34537 },
  "birulia": { name: "Birulia Bus Stand", lat: 23.84687, lng: 90.33989 },
  "dsc": { name: "Daffodil Smart City", lat: 23.87909, lng: 90.32148 },

  "rajlokkhi": { name: "Uttara - Rajlokkhi", lat: 23.86433, lng: 90.39994 },
  "house": { name: "House Building", lat: 23.87429, lng: 90.40042 },
  "zomzoom": { name: "Grand Zomzoom Tower", lat: 23.8744, lng: 90.3895 },
  "diyabari": { name: "Diyabari Bridge", lat: 23.85818, lng: 90.3591 },
  "beribadh-diabari": { name: "Beribadh (Diabari)", lat: 23.852, lng: 90.348 },
  "khagan": { name: "Khagan", lat: 23.875, lng: 90.311 },

  "ecb": { name: "ECB Chotttor", lat: 23.82257, lng: 90.39344 },
  "kalshi": { name: "Kalshi More", lat: 23.82182, lng: 90.37736 },
  "mirpur12": { name: "Mirpur 12", lat: 23.82538, lng: 90.36972 },
  "mirpur10": { name: "Mirpur 10", lat: 23.80836, lng: 90.36826 },
  "mirpur2": { name: "Mirpur 02", lat: 23.80634, lng: 90.35703 },
  "sony": { name: "Mirpur 01 - Sony Cinema Hall", lat: 23.80049, lng: 90.35539 },
  "commerce": { name: "Commerce College", lat: 23.80675, lng: 90.35293 },
  "gudaraghat": { name: "Gudaraghat", lat: 23.79972, lng: 90.35098 },
  "beribadh-mirpur": { name: "Beribadh (Mirpur)", lat: 23.81482, lng: 90.34085 },
  "akran": { name: "Akran", lat: 23.8576, lng: 90.31214 },

  "konabari-pukurpar": { name: "Konabari Pukur Par", lat: 23.943, lng: 90.301 },
  "norshingpur": { name: "Norshingpur", lat: 23.93159, lng: 90.30757 },
  "ghosbag": { name: "Ghosbag", lat: 23.922, lng: 90.3115 },
  "zirabo": { name: "Zirabo", lat: 23.91222, lng: 90.3194 },
  "ashulia": { name: "Ashulia Bazar", lat: 23.898, lng: 90.323 },
  "paragram": { name: "Paragram", lat: 23.87508, lng: 90.32141 },

  "bagbari": { name: "Bagbari (Sristy School)", lat: 23.93655, lng: 90.27505 },
  "baipail": { name: "Baipail", lat: 23.93835, lng: 90.27123 },
  "polti": { name: "Polti Biddut", lat: 23.92534, lng: 90.263 },
  "nabinagar": { name: "Nabinagar", lat: 23.91237, lng: 90.26052 },
  "bitmail": { name: "Bitmail", lat: 23.89553, lng: 90.27093 },
  "prantik": { name: "Prantik", lat: 23.8897, lng: 90.27196 },
  "ju": { name: "JU", lat: 23.88255, lng: 90.26704 },
  "cb": { name: "C&B", lat: 23.87256, lng: 90.27318 },
  "kolma": { name: "Kolma", lat: 23.87544, lng: 90.28786 },
  "charabag": { name: "Charabag", lat: 23.88593, lng: 90.31083 },
  "kumkumari": { name: "Kumkumari", lat: 23.8792, lng: 90.31305 },

  "savar": { name: "Savar Bus Stand", lat: 23.84794, lng: 90.2569 },
  "radio": { name: "Radio Colony", lat: 23.85871, lng: 90.26232 }
};

var BUS_ROUTES = [
  {
    id: "R1",
    color: "#58a6ff",
    title: "Dhanmondi ⇄ DSC",
    stops: ["soh", "shyamoli", "technical", "mazar", "konabari", "eastern", "birulia", "dsc"]
  },
  {
    id: "R2",
    color: "#f97316",
    title: "Uttara - Rajlokkhi ⇄ DSC",
    stops: ["rajlokkhi", "house", "zomzoom", "diyabari", "beribadh-diabari", "birulia", "khagan", "dsc"]
  },
  {
    id: "R3",
    color: "#a855f7",
    title: "ECB Chotttor ⇄ Mirpur ⇄ DSC",
    stops: ["ecb", "kalshi", "mirpur12", "mirpur10", "mirpur2", "sony", "commerce", "gudaraghat",
      "beribadh-mirpur", "eastern", "birulia", "akran", "dsc"]
  },
  {
    id: "R4",
    color: "#34d399",
    title: "Konabari Pukur Par ⇄ Zirabo ⇄ Ashulia Bazar ⇄ DSC",
    stops: ["konabari-pukurpar", "norshingpur", "ghosbag", "zirabo", "ashulia", "paragram", "dsc"]
  },
  {
    id: "R5",
    color: "#ec4899",
    title: "Baipail ⇄ Nabinagar ⇄ C&B ⇄ DSC",
    stops: ["bagbari", "baipail", "polti", "nabinagar", "bitmail", "prantik", "ju", "cb", "kolma",
      "charabag", "kumkumari", "dsc"]
  },
  {
    id: "R6",
    color: "#f59e0b",
    title: "Savar ⇄ C&B ⇄ DSC",
    stops: ["savar", "radio", "cb", "kolma", "charabag", "kumkumari", "dsc"]
  }
];

if (typeof module !== "undefined" && module.exports) {
  module.exports = { BUS_STOPS: BUS_STOPS, BUS_ROUTES: BUS_ROUTES };
}
