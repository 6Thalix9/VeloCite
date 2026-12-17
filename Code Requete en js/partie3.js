// =====================================================================
// partie3.js -- Agregation, geospatial et texte (projet VeloCite)
// Groupe : Berkehan Kocak, Ahmad Hussein
// A lancer APRES partie2.js (base nettoyee) : mongosh --file partie3.js
// =====================================================================
db = db.getSiblingDB("velocite");
const show = (titre, curseur) => { print("\n=== " + titre); printjson(curseur.toArray()); };

// a. nombre de trajets et duree moyenne par type de velo et par meteo
show("3.1 a", db.trajets.aggregate([
  { $group: { _id: { type: "$velo.type", meteo: "$meteo" },
              nb_trajets: { $sum: 1 }, duree_moyenne: { $avg: "$duree_min" } } },
  { $project: { _id: 0, type: "$_id.type", meteo: "$_id.meteo", nb_trajets: 1,
                duree_moyenne: { $round: ["$duree_moyenne", 2] } } },
  { $sort: { type: 1, duree_moyenne: 1 } }
]));

// b. les 5 stations de depart les plus frequentees, avec nom et quartier
show("3.1 b", db.trajets.aggregate([
  { $group: { _id: "$depart.station_id", nb_departs: { $sum: 1 } } },
  { $sort: { nb_departs: -1 } },
  { $limit: 5 },
  { $lookup: { from: "stations", localField: "_id", foreignField: "_id", as: "st" } },
  { $unwind: "$st" },
  { $project: { _id: 0, station: "$_id", nom: "$st.nom", quartier: "$st.quartier", nb_departs: 1 } }
]));

// c. repartition des trajets selon l'heure de depart (UTC)
show("3.1 c", db.trajets.aggregate([
  { $group: { _id: { $hour: "$depart.date" }, nb_trajets: { $sum: 1 } } },
  { $sort: { _id: 1 } }
]));
// variante en heure de Paris : { $hour: { date: "$depart.date", timezone: "Europe/Paris" } }

// d. chiffre d'affaires de chaque mois de 2025
show("3.1 d", db.trajets.aggregate([
  { $match: { "depart.date": { $gte: ISODate("2025-01-01T00:00:00Z"), $lt: ISODate("2026-01-01T00:00:00Z") } } },
  { $group: { _id: { $month: "$depart.date" }, chiffre_affaires: { $sum: "$prix" }, nb_trajets: { $sum: 1 } } },
  { $project: { mois: "$_id", _id: 0, nb_trajets: 1, chiffre_affaires: { $round: ["$chiffre_affaires", 2] } } },
  { $sort: { mois: 1 } }
]));

// e. les 3 types d'incidents les plus frequents
show("3.1 e", db.trajets.aggregate([
  { $match: { incidents: { $exists: true } } },
  { $unwind: "$incidents" },
  { $group: { _id: "$incidents.type", nb: { $sum: 1 } } },
  { $sort: { nb: -1 } },
  { $limit: 3 }
]));

// f. par formule : nombre d'usagers, age moyen, nombre moyen de trajets par usager
// On regroupe d'abord les 200 000 trajets par usager (5 000 groupes), PUIS on joint vers
// usagers sur _id (index natif) : 5 000 recherches indexees au lieu de 5 000 parcours de trajets.
show("3.1 f", db.trajets.aggregate([
  { $group: { _id: "$usager_id", nb_trajets: { $sum: 1 } } },
  { $lookup: { from: "usagers", localField: "_id", foreignField: "_id", as: "u" } },
  { $unwind: "$u" },
  { $group: { _id: "$u.abonnement.formule", nb_usagers: { $sum: 1 },
              age_moyen: { $avg: "$u.age" }, trajets_par_usager: { $avg: "$nb_trajets" } } },
  { $project: { formule: "$_id", _id: 0, nb_usagers: 1,
                age_moyen: { $round: ["$age_moyen", 1] }, trajets_par_usager: { $round: ["$trajets_par_usager", 1] } } },
  { $sort: { nb_usagers: -1 } }
]));
// controle : aucun usager sans trajet, donc nb_usagers couvre bien les 5 000 usagers
print("Usagers sans trajet :", 5000 - db.trajets.distinct("usager_id").length);

// g. note moyenne des avis par quartier
show("3.1 g", db.avis.aggregate([
  { $lookup: { from: "stations", localField: "station_id", foreignField: "_id", as: "st" } },
  { $unwind: "$st" },
  { $group: { _id: "$st.quartier", note_moyenne: { $avg: "$note" }, nb_avis: { $sum: 1 } } },
  { $project: { quartier: "$_id", _id: 0, nb_avis: 1, note_moyenne: { $round: ["$note_moyenne", 2] } } },
  { $sort: { note_moyenne: -1 } }
]));

// h. trajets dont la station d'arrivee n'existe pas (96 avant nettoyage, 0 apres)
show("3.1 h", db.trajets.aggregate([
  { $lookup: { from: "stations", localField: "arrivee.station_id", foreignField: "_id", as: "st_arr" } },
  { $match: { st_arr: { $size: 0 } } },
  { $group: { _id: "$arrivee.station_id", nb_trajets: { $sum: 1 } } }
]));

// i. statistiques par station enregistrees dans stats_stations
db.trajets.aggregate([
  { $group: { _id: "$depart.station_id", departs: { $sum: 1 }, duree_moyenne: { $avg: "$duree_min" } } },
  { $unionWith: { coll: "trajets", pipeline: [
      { $group: { _id: "$arrivee.station_id", arrivees: { $sum: 1 } } } ] } },
  { $group: { _id: "$_id", departs: { $sum: "$departs" }, arrivees: { $sum: "$arrivees" },
              duree_moyenne: { $max: "$duree_moyenne" } } },
  { $lookup: { from: "stations", localField: "_id", foreignField: "_id", as: "st" } },
  { $unwind: "$st" },
  { $project: { nom: "$st.nom", quartier: "$st.quartier", departs: 1, arrivees: 1,
                solde: { $subtract: ["$arrivees", "$departs"] },
                duree_moyenne: { $round: ["$duree_moyenne", 2] } } },
  { $out: "stats_stations" }
]);
print("\nstats_stations :", db.stats_stations.countDocuments());
show("stats_stations (top 3)", db.stats_stations.find().sort({ departs: -1 }).limit(3));

// ============================ 3.2 GEOSPATIAL ============================
db.stations.createIndex({ position: "2dsphere" });

// a. stations situees dans un rectangle englobant Lyon
const lyon = { type: "Polygon", coordinates: [[[4.75, 45.70], [4.95, 45.70], [4.95, 45.82], [4.75, 45.82], [4.75, 45.70]]] };
print("\nStations dans Lyon :", db.stations.countDocuments({ position: { $geoWithin: { $geometry: lyon } } }),
      "/", db.stations.countDocuments());
// liste des stations hors du rectangle (filtre sur les coordonnees)
show("Stations hors de Lyon", db.stations.find({ $or: [
    { "position.coordinates.0": { $lt: 4.75 } }, { "position.coordinates.0": { $gt: 4.95 } },
    { "position.coordinates.1": { $lt: 45.70 } }, { "position.coordinates.1": { $gt: 45.82 } } ] },
  { nom: 1, position: 1 }));
// Avant nettoyage : 119 / 120, ST117 "Vaise - Theatre" en [45.77405, 4.80264] (Somalie).
// Correction (deja faite en 2.3) :
db.stations.updateMany({ "position.coordinates.0": { $gt: 5 } },
  [{ $set: { "position.coordinates": { $reverseArray: "$position.coordinates" } } }]);

// b. les 5 stations les plus proches de la place Bellecour, distance en metres
show("3.2 b", db.stations.aggregate([
  { $geoNear: { near: { type: "Point", coordinates: [4.8320, 45.7578] },
                distanceField: "distance_m", spherical: true } },
  { $limit: 5 },
  { $project: { nom: 1, distance_m: { $round: ["$distance_m", 0] } } }
]));

// c. stations a moins d'un kilometre de la gare Part-Dieu (rayon en radians = km / 6378.1)
print("\n3.2 c :", db.stations.countDocuments({
  position: { $geoWithin: { $centerSphere: [[4.8590, 45.7605], 1 / 6378.1] } } }));

// ============================ 3.3 TEXTE ============================
db.avis.createIndex({ commentaire: "text" }, { default_language: "french" });
print("\nAvis qui parlent de batterie :", db.avis.countDocuments({ $text: { $search: "batterie" } }));
print("Avis 'station' sans 'application' :", db.avis.countDocuments({ $text: { $search: "station -application" } }));
show("Exemples", db.avis.find({ $text: { $search: "station -application" } },
                              { _id: 0, note: 1, commentaire: 1, score: { $meta: "textScore" } })
                        .sort({ score: { $meta: "textScore" } }).limit(5));
