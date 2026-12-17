// =====================================================================
// generer_velocite.js -- Base fictive "velocite" (projet DATA-IA-EXE705)
// Service fictif de velos en libre-service a Lyon.
// Utilisation (dans un terminal, PAS dans mongosh) :
//     mongosh --file generer_velocite.js
// Le script SUPPRIME puis recree la base "velocite".
// Les donnees sont pseudo-aleatoires mais REPRODUCTIBLES : avec la meme
// graine, tous les groupes obtiennent exactement les memes documents.
// =====================================================================

const NOM_BASE    = "velocite";
const NB_STATIONS = 120;      // 10 quartiers x 12 stations
const NB_USAGERS  = 5000;
const NB_TRAJETS  = 200000;   // reduire (ex. 50000) si la machine est lente
const NB_AVIS     = 3000;
const GRAINE      = 2026;     // ne pas modifier : sert aux verifications
const LOT         = 5000;     // taille des paquets envoyes par insertMany

// ---------- generateur pseudo-aleatoire reproductible (mulberry32) ----------
let etat = GRAINE >>> 0;
function alea() {
  etat = (etat + 0x6D2B79F5) | 0;
  let t = Math.imul(etat ^ (etat >>> 15), 1 | etat);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
function entier(min, max) { return min + Math.floor(alea() * (max - min + 1)); }
function choix(tab) { return tab[Math.floor(alea() * tab.length)]; }
function choixPondere(tab, poids) {
  let r = alea() * poids.reduce((a, b) => a + b, 0);
  for (let i = 0; i < tab.length; i++) { r -= poids[i]; if (r < 0) return tab[i]; }
  return tab[tab.length - 1];
}
function cumul(poids) { const c = []; let t = 0; for (const p of poids) { t += p; c.push(t); } return c; }
function tirage(c) {                 // indice tire selon un tableau de poids cumules
  const r = alea() * c[c.length - 1];
  let lo = 0, hi = c.length - 1;
  while (lo < hi) { const m = (lo + hi) >> 1; if (r < c[m]) hi = m; else lo = m + 1; }
  return lo;
}
function arrondi(x, n) { const p = Math.pow(10, n); return Math.round(x * p) / p; }
function pad(n, l) { return String(n).padStart(l, "0"); }
function sansAccent(s) { return s.normalize("NFD").replace(/[\u0300-\u036f]/g, ""); }
function dateEntre(debut, fin) {
  return new Date(debut.getTime() + Math.floor(alea() * (fin.getTime() - debut.getTime())));
}
function sousEnsemble(tab, max) {
  const res = [];
  for (const x of tab) if (res.length < max && alea() < 0.35) res.push(x);
  return res;
}
function distanceKm(a, b) {          // distance a vol d'oiseau (formule de haversine)
  const R = 6371, rad = Math.PI / 180;
  const dLat = (b[1] - a[1]) * rad, dLon = (b[0] - a[0]) * rad;
  const h = Math.sin(dLat / 2) ** 2 +
            Math.cos(a[1] * rad) * Math.cos(b[1] * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

const base = db.getSiblingDB(NOM_BASE);
print("Suppression de l'ancienne base \"" + NOM_BASE + "\" si elle existe...");
base.dropDatabase();

// ============================== STATIONS ==============================
const quartiers = [
  { nom: "Presqu'île",   lon: 4.8330, lat: 45.7600, attrait: 1.5, qualite:  0.6 },
  { nom: "Part-Dieu",    lon: 4.8570, lat: 45.7610, attrait: 1.6, qualite: -0.4 },
  { nom: "Croix-Rousse", lon: 4.8320, lat: 45.7760, attrait: 1.0, qualite:  0.2 },
  { nom: "Vieux Lyon",   lon: 4.8270, lat: 45.7620, attrait: 1.1, qualite:  0.3 },
  { nom: "Confluence",   lon: 4.8180, lat: 45.7420, attrait: 1.2, qualite:  0.5 },
  { nom: "Guillotière",  lon: 4.8420, lat: 45.7530, attrait: 1.2, qualite:  0.0 },
  { nom: "Brotteaux",    lon: 4.8520, lat: 45.7690, attrait: 1.0, qualite:  0.1 },
  { nom: "Gerland",      lon: 4.8350, lat: 45.7280, attrait: 0.8, qualite: -0.6 },
  { nom: "Monplaisir",   lon: 4.8700, lat: 45.7440, attrait: 0.8, qualite:  0.0 },
  { nom: "Vaise",        lon: 4.8040, lat: 45.7770, attrait: 0.7, qualite: -0.3 }
];
const lieux = ["Mairie", "Gare", "Marché", "Église", "Parc", "Lycée",
               "Pont", "Musée", "Théâtre", "Hôpital", "Université", "Piscine"];
const attraitLieu = [1.5, 3, 1.5, 1, 1.2, 1, 1.2, 1, 1, 1.3, 2.5, 1];   // gares et universites tres frequentees
const services = ["borne_electrique", "abri", "atelier_reparation", "totem_info"];
const popularite = [];              // poids internes, non stockes dans la base
const qualiteStation = [];

const stations = [];
let n = 0;
for (const q of quartiers) {
  for (let k = 0; k < 12; k++) {
    n++;
    const lon = arrondi(q.lon + (alea() - 0.5) * 0.016, 5);
    const lat = arrondi(q.lat + (alea() - 0.5) * 0.012, 5);
    stations.push({
      _id: "ST" + pad(n, 3),
      nom: q.nom + " - " + lieux[k],
      quartier: q.nom,
      position: { type: "Point", coordinates: [lon, lat] },
      capacite: choix([10, 15, 20, 25, 30, 40]),
      services: sousEnsemble(services, 3),
      mise_en_service: dateEntre(new Date("2018-01-01"), new Date("2024-12-31"))
    });
    popularite.push(q.attrait * attraitLieu[k]);
    qualiteStation.push(q.qualite);
  }
}
// copie des stations utilisee pour l'insertion
const stationsInserees = JSON.parse(JSON.stringify(stations));
stationsInserees.forEach((st, i) => { st.mise_en_service = stations[i].mise_en_service; });
stationsInserees[24].capacite = String(stationsInserees[24].capacite);
stationsInserees[87].capacite = String(stationsInserees[87].capacite);
stationsInserees[116].position.coordinates.reverse();
base.stations.insertMany(stationsInserees);
print("stations : " + base.stations.countDocuments());

// ============================== USAGERS ===============================
const prenoms = ["Léa", "Hugo", "Chloé", "Lucas", "Emma", "Nathan", "Inès", "Louis",
                 "Manon", "Adam", "Jade", "Gabriel", "Zoé", "Rayan", "Camille", "Noah",
                 "Sarah", "Yanis", "Lina", "Théo", "Amel", "Karim", "Élise", "Mathis"];
const noms = ["Martin", "Bernard", "Dubois", "Moreau", "Laurent", "Garcia", "Roux",
              "Fontaine", "Benali", "Nguyen", "Lefèvre", "Mercier", "Chevalier",
              "Faure", "Girard", "Haddad", "Perrin", "Morel", "Diallo", "Rousseau"];
const villes = ["Lyon", "Villeurbanne", "Vénissieux", "Caluire-et-Cuire", "Bron"];
const formules = ["annuel", "mensuel", "occasionnel"];
const prixFormule = { annuel: 3.5, mensuel: 5, occasionnel: 0 };
const badgesPossibles = ["lève-tôt", "noctambule", "100_trajets", "écolo", "explorateur"];

const usagers = [];
const formuleDe = [];
for (let i = 1; i <= NB_USAGERS; i++) {
  const prenom = choix(prenoms), nom = choix(noms);
  const formule = choixPondere(formules, [35, 25, 40]);
  formuleDe.push(formule);
  const u = {
    _id: "U" + pad(i, 5),
    prenom: prenom,
    nom: nom,
    email: sansAccent(prenom + "." + nom).toLowerCase() + i + "@exemple.fr",
    age: entier(16, 75),
    ville: choixPondere(villes, [60, 15, 10, 8, 7]),
    inscription: dateEntre(new Date("2022-01-01"), new Date("2024-12-31")),
    abonnement: { formule: formule, prix_mensuel: prixFormule[formule] },
    preferences: { electrique: alea() < 0.4, notifications: alea() < 0.7 },
    porte_monnaie: arrondi(alea() * 50, 2),
    badges: sousEnsemble(badgesPossibles, 3)
  };
  const r = alea();
  if (r < 0.03) delete u.age;
  else if (r < 0.035) u.age = String(u.age);
  else if (r < 0.055) u.ville = choix(["lyon", "LYON", " Lyon "]);
  usagers.push(u);
}
for (let k = 0; k < 25; k++) {
  usagers[4000 + k].email = usagers[100 + 7 * k].email;
}
for (let i = 0; i < usagers.length; i += LOT) base.usagers.insertMany(usagers.slice(i, i + LOT));
print("usagers : " + base.usagers.countDocuments());

// ============================== TRAJETS ===============================
const heures = [];
const poidsHeures = [1, 1, 1, 1, 1, 2, 4, 9, 12, 7, 5, 5, 6, 6, 5, 5, 7, 11, 12, 8, 5, 4, 3, 2];
for (let h = 0; h < 24; h++) heures.push(h);
const meteos = ["soleil", "nuageux", "pluie", "vent"];
const ralentissement = { soleil: 1, nuageux: 1.03, pluie: 1.18, vent: 1.1 };
const incidentsElec = ["batterie", "crevaison", "freins", "chaîne", "selle"];
const incidentsMeca = ["crevaison", "freins", "chaîne", "selle"];
const debut2025 = new Date("2025-01-01T00:00:00Z").getTime();
const saison = [0.6, 0.65, 0.85, 1.0, 1.15, 1.25, 1.3, 1.1, 1.2, 1.0, 0.8, 0.6];   // par mois
const poidsJours = [];
for (let j = 0; j < 365; j++) poidsJours.push(saison[new Date(debut2025 + j * 86400000).getUTCMonth()]);
const cumulJours = cumul(poidsJours);
const cumulStations = cumul(popularite);

let lot = [];
let total = 0;
for (let i = 1; i <= NB_TRAJETS; i++) {
  const iu = Math.floor(Math.pow(alea(), 2) * NB_USAGERS);    // quelques gros utilisateurs
  const dep = stations[tirage(cumulStations)];
  const arr = alea() < 0.08 ? dep : stations[tirage(cumulStations)];
  const electrique = alea() < 0.35;
  const jour = tirage(cumulJours);
  const heure = choixPondere(heures, poidsHeures);
  const dateDep = new Date(debut2025 + jour * 86400000 + heure * 3600000 + entier(0, 3599) * 1000);
  let distance = dep === arr ? 1 + alea() * 7
                             : distanceKm(dep.position.coordinates, arr.position.coordinates) * 1.3;
  const meteo = choixPondere(meteos, [50, 25, 15, 10]);
  const vitesse = (electrique ? 18 : 13) * (0.75 + alea() * 0.5);
  let duree = Math.round(distance / vitesse * 60 * ralentissement[meteo] + 2);
  const formule = formuleDe[iu];
  let prix = formule === "occasionnel" ? 1.5 + 0.05 * duree
                                       : Math.max(0, Math.ceil((duree - 30) / 30));
  if (electrique) prix += 0.5;
  const t = {
    usager_id: usagers[iu]._id,
    velo: { id: "V" + pad(entier(1, 1500), 4), type: electrique ? "electrique" : "mecanique" },
    depart: { station_id: dep._id, date: dateDep },
    arrivee: { station_id: arr._id, date: new Date(dateDep.getTime() + duree * 60000) },
    duree_min: duree,
    distance_km: arrondi(distance, 2),
    prix: arrondi(prix, 2),
    meteo: meteo
  };
  if (alea() < 0.03) {
    t.incidents = [{ type: electrique ? choixPondere(incidentsElec, [35, 25, 20, 10, 10])
                                      : choixPondere(incidentsMeca, [40, 25, 25, 10]),
                     signale_a: new Date(dateDep.getTime() + entier(1, duree) * 60000) }];
  }
  const r = alea();
  if (r < 0.002) t.duree_min = -t.duree_min;
  else if (r < 0.003) t.distance_km = 0;
  else if (r < 0.0035) t.arrivee.station_id = "ST999";
  lot.push(t);
  if (lot.length === LOT) {
    base.trajets.insertMany(lot);
    total += lot.length;
    lot = [];
    if (total % 50000 === 0) print("  trajets inseres : " + total);
  }
}
if (lot.length > 0) base.trajets.insertMany(lot);
print("trajets : " + base.trajets.countDocuments());

// ================================ AVIS ================================
const positifs = ["Station bien placée", "Vélos propres et en bon état", "Borne rapide",
                  "Toujours des places libres", "Application simple et pratique",
                  "Batterie électrique au top", "Très pratique pour aller au travail"];
const negatifs = ["Station souvent vide le matin", "Freins à revoir", "Borne en panne",
                  "Station pleine, impossible de déposer le vélo", "Application qui plante",
                  "Batterie vide au départ", "Selle cassée"];
const avis = [];
for (let i = 0; i < NB_AVIS; i++) {
  const is = tirage(cumulStations);
  const qs = qualiteStation[is];
  const note = choixPondere([1, 2, 3, 4, 5],
    [10 * (1 - Math.min(qs, 0) * 2), 12 * (1 - Math.min(qs, 0) * 2), 18,
     30 * (1 + Math.max(qs, 0)), 30 * (1 + Math.max(qs, 0))]);
  const phrase = note >= 4 ? choix(positifs) : note <= 2 ? choix(negatifs)
                           : choix(positifs) + ", mais " + choix(negatifs).toLowerCase();
  avis.push({
    usager_id: usagers[entier(0, NB_USAGERS - 1)]._id,
    station_id: stations[is]._id,
    note: note,
    commentaire: phrase + ".",
    date: dateEntre(new Date("2025-01-01"), new Date("2025-12-31"))
  });
}
base.avis.insertMany(avis);
print("avis : " + base.avis.countDocuments());

print("Base \"" + NOM_BASE + "\" generee avec succes.");
