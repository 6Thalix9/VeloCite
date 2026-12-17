// =====================================================================
// partie2.js -- Requetes CRUD et qualite des donnees (projet VeloCite)
// Groupe : Berkehan Kocak, Ahmad Hussein
// Lancement : mongosh --file partie2.js
// Le script suit l'ordre du rapport : 2.1 et 2.2 sur la base brute,
// puis 2.3 (nettoyage) et 2.4 (mises a jour metier).
// Les nombres en commentaire sont ceux obtenus sur la base generee avec GRAINE = 2026.
// =====================================================================
db = db.getSiblingDB("velocite");

// ============================ 2.1 RECHERCHES ============================
// a. stations de Confluence, de la plus grande a la plus petite capacite (12)
printjson(db.stations.find({ quartier: "Confluence" }, { _id: 0, nom: 1, capacite: 1 })
  .sort({ capacite: -1 }).toArray());

// b. usagers de moins de 25 ans a la formule annuelle (247 sur la base brute)
print("b :", db.usagers.countDocuments({ age: { $lt: 25 }, "abonnement.formule": "annuel" }));
db.usagers.find({ age: { $lt: 25 }, "abonnement.formule": "annuel" },
                { _id: 0, prenom: 1, nom: 1, age: 1 }).limit(5).forEach(printjson);

// c. trajets electriques de plus de 30 min par temps de pluie (494)
const filtreC = { meteo: "pluie", "velo.type": "electrique", duree_min: { $gt: 30 } };
print("c :", db.trajets.countDocuments(filtreC));
db.trajets.find(filtreC, { _id: 0, usager_id: 1, duree_min: 1, distance_km: 1 }).limit(5).forEach(printjson);

// d. usagers ayant les badges "ecolo" ET "leve-tot" (535)
print("d :", db.usagers.countDocuments({ badges: { $all: ["écolo", "lève-tôt"] } }));

// e. stations avec borne electrique mais sans abri (23)
const filtreE = { services: { $eq: "borne_electrique", $ne: "abri" } };
print("e :", db.stations.countDocuments(filtreE));
db.stations.find(filtreE, { _id: 0, nom: 1, services: 1 }).limit(5).forEach(printjson);

// f. trajets avec un incident de type "freins" (1406)
print("f :", db.trajets.countDocuments({ "incidents.type": "freins" }));
db.trajets.find({ "incidents.type": "freins" },
                { _id: 0, usager_id: 1, "velo.type": 1, incidents: 1 }).limit(3).forEach(printjson);

// g. les 10 trajets les plus longs (distance) de janvier 2025
printjson(db.trajets.find(
  { "depart.date": { $gte: ISODate("2025-01-01T00:00:00Z"), $lt: ISODate("2025-02-01T00:00:00Z") } },
  { _id: 0, usager_id: 1, distance_km: 1, duree_min: 1, "depart.date": 1 })
  .sort({ distance_km: -1 }).limit(10).toArray());

// h. 3e page de 20 avis a 1 etoile, du plus recent au plus ancien (314 avis a 1 etoile)
printjson(db.avis.find({ note: 1 }, { _id: 0, station_id: 1, commentaire: 1, date: 1 })
  .sort({ date: -1 }).skip(40).limit(20).toArray());

// ============================ 2.2 AUDIT ============================
const villesValides = ["Lyon", "Villeurbanne", "Vénissieux", "Caluire-et-Cuire", "Bron"];
const audit = {
  "Coordonnees inversees (longitude > 5)":   db.stations.countDocuments({ "position.coordinates.0": { $gt: 5 } }),          // 1
  "Capacite stockee en texte":               db.stations.countDocuments({ capacite: { $type: "string" } }),                 // 2
  "Age manquant":                            db.usagers.countDocuments({ age: { $exists: false } }),                         // 165
  "Age stocke en texte":                     db.usagers.countDocuments({ age: { $type: "string" } }),                        // 25
  "Ville saisie de facon heterogene":        db.usagers.countDocuments({ ville: { $nin: villesValides } }),                  // 104
  "Duree negative":                          db.trajets.countDocuments({ duree_min: { $lt: 0 } }),                           // 414
  "Distance nulle":                          db.trajets.countDocuments({ distance_km: { $lte: 0 } }),                        // 196
  "Station d'arrivee inexistante":           db.trajets.countDocuments({ "arrivee.station_id": { $nin: db.stations.distinct("_id") } }), // 96
  "Duree incoherente avec les dates":        db.trajets.countDocuments({ $expr: { $ne: ["$duree_min",
                                               { $round: [{ $divide: [{ $subtract: ["$arrivee.date", "$depart.date"] }, 60000] }, 0] }] } }) // 414
};
const emailsDoublons = db.usagers.aggregate([
  { $group: { _id: "$email", n: { $sum: 1 }, ids: { $push: "$_id" } } },
  { $match: { n: { $gt: 1 } } }
]).toArray();
audit["Emails en double (emails / documents)"] =
  emailsDoublons.length + " / " + emailsDoublons.reduce((s, g) => s + g.n, 0);                                              // 25 / 50
printjson(audit);
printjson(emailsDoublons.slice(0, 3));
// Controles sans defaut : references usager_id et avis valides, notes 1..5, age 16..75, prix >= 0
print("Trajets avec usager inconnu :", db.trajets.countDocuments({ usager_id: { $nin: db.usagers.distinct("_id") } }));  // 0
print("Avis avec station inconnue :", db.avis.countDocuments({ station_id: { $nin: db.stations.distinct("_id") } }));    // 0

// ============================ 2.3 NETTOYAGE ============================
// (memes commandes que nettoyage.js ; chaque bloc affiche le nombre avant/apres)
function etape(titre, compter, corriger) {
  const avant = compter();
  const res = corriger();
  print(titre + " -- avant : " + avant + ", apres : " + compter() + "  " + JSON.stringify(res));
}

// 1. Coordonnees inversees -> corriger (on remet [longitude, latitude])
etape("Coordonnees inversees",
  () => db.stations.countDocuments({ "position.coordinates.0": { $gt: 5 } }),
  () => db.stations.updateMany({ "position.coordinates.0": { $gt: 5 } },
          [{ $set: { "position.coordinates": { $reverseArray: "$position.coordinates" } } }]));

// 2. Capacite en texte -> corriger (conversion en entier)
etape("Capacite en texte",
  () => db.stations.countDocuments({ capacite: { $type: "string" } }),
  () => db.stations.updateMany({ capacite: { $type: "string" } }, [{ $set: { capacite: { $toInt: "$capacite" } } }]));

// 3. Age en texte -> corriger
etape("Age en texte",
  () => db.usagers.countDocuments({ age: { $type: "string" } }),
  () => db.usagers.updateMany({ age: { $type: "string" } }, [{ $set: { age: { $toInt: "$age" } } }]));

// 4. Age manquant -> conserver (l'usager et ses trajets restent valides ; les $avg ignorent les champs absents)
print("Age manquant (conserve) :", db.usagers.countDocuments({ age: { $exists: false } }));

// 5. Ville heterogene -> corriger (normalisation en "Lyon")
etape("Ville heterogene",
  () => db.usagers.countDocuments({ ville: { $nin: villesValides } }),
  () => db.usagers.updateMany({ ville: { $regex: /^\s*lyon\s*$/i, $ne: "Lyon" } }, { $set: { ville: "Lyon" } }));

// 6. Emails en double -> corriger le compte le plus recent (on ne supprime pas : il a des trajets)
etape("Emails en double",
  () => db.usagers.aggregate([{ $group: { _id: "$email", n: { $sum: 1 } } },
                              { $match: { n: { $gt: 1 } } }]).toArray().length,
  () => {
    let n = 0;
    db.usagers.aggregate([
      { $sort: { _id: 1 } },
      { $group: { _id: "$email", ids: { $push: "$_id" } } },
      { $match: { "ids.1": { $exists: true } } }
    ]).forEach(g => g.ids.slice(1).forEach(id => {
      n += db.usagers.updateOne({ _id: id }, [{ $set: {
        email: { $concat: [{ $toLower: "$_id" }, "@a-verifier.exemple.fr"] },
        email_a_verifier: true } }]).modifiedCount;
    }));
    return { modifies: n };
  });

// 7. Duree negative -> corriger (valeur absolue, coherente avec arrivee.date - depart.date)
etape("Duree negative",
  () => db.trajets.countDocuments({ duree_min: { $lt: 0 } }),
  () => db.trajets.updateMany({ duree_min: { $lt: 0 } }, [{ $set: { duree_min: { $abs: "$duree_min" } } }]));

// 8. Distance nulle -> conserver le trajet, distance marquee inconnue (null)
etape("Distance nulle",
  () => db.trajets.countDocuments({ distance_km: { $lte: 0 } }),
  () => db.trajets.updateMany({ distance_km: { $lte: 0 } }, { $set: { distance_km: null } }));

// 9. Station d'arrivee inexistante (ST999) -> supprimer (96 trajets, 0,05 % de la base)
const stationsValides = db.stations.distinct("_id");
etape("Station d'arrivee inexistante",
  () => db.trajets.countDocuments({ "arrivee.station_id": { $nin: stationsValides } }),
  () => db.trajets.deleteMany({ "arrivee.station_id": { $nin: stationsValides } }));
print("Trajets restants :", db.trajets.countDocuments());   // 199904

// ============================ 2.4 MISES A JOUR METIER ============================
// Credit de 5 euros aux usagers ayant le badge "100_trajets" (1784)
printjson(db.usagers.updateMany({ badges: "100_trajets" }, { $inc: { porte_monnaie: 5 } }));

// Badge "fidele" aux usagers inscrits avant 2023, sans doublon (1724)
printjson(db.usagers.updateMany({ inscription: { $lt: ISODate("2023-01-01T00:00:00Z") } },
                                { $addToSet: { badges: "fidèle" } }));

// Nouvelle station ST121 par upsert, lancee deux fois
function upsertST121() {
  return db.stations.updateOne(
    { _id: "ST121" },
    { $set: { nom: "Confluence - Musée", quartier: "Confluence",
              position: { type: "Point", coordinates: [4.818, 45.742] },
              capacite: 20, services: ["borne_electrique"] },
      $setOnInsert: { mise_en_service: new Date() } },
    { upsert: true });
}
printjson(upsertST121());   // 1er appel : matchedCount 0, upsertedCount 1, upsertedId "ST121"
printjson(upsertST121());   // 2e appel  : matchedCount 1, modifiedCount 0, upsertedCount 0
