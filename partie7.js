// =====================================================================
// partie7.js -- Recherche personnelle : notions hors cours (projet VeloCite)
// Groupe : Berkehan Kocak, Ahmad Hussein
// R1, R3, R4 : sur la base nettoyee. R2 : sur le replica set de la partie 5
//   mongosh "mongodb://localhost:27018,localhost:27019,localhost:27020/velocite?replicaSet=rs0" --file partie7.js
// =====================================================================
db = db.getSiblingDB("velocite");

// ============================ R1. VALIDATION DE SCHEMA ============================
const schemaTrajet = { $jsonSchema: {
  bsonType: "object",
  required: ["usager_id", "duree_min"],
  properties: {
    usager_id: { bsonType: "string", description: "identifiant d'usager obligatoire" },
    duree_min: { bsonType: ["int", "long", "double"], minimum: 0,
                 description: "duree en minutes, positive ou nulle" } } } };

// Documents deja presents qui ne respectent pas la regle (0 apres le nettoyage, 414 avant)
print("Non conformes :", db.trajets.countDocuments({ $nor: [schemaTrajet] }));

db.runCommand({ collMod: "trajets", validator: schemaTrajet,
                validationLevel: "strict", validationAction: "error" });

// Insertion invalide 1 : duree negative
try { db.trajets.insertOne({ usager_id: "U00001", duree_min: -5 }); }
catch (e) { print("Rejet 1 :", e.message); }          // Document failed validation
// Insertion invalide 2 : pas d'usager_id
try { db.trajets.insertOne({ duree_min: 12 }); }
catch (e) { print("Rejet 2 :", e.message); }
// Insertion valide
const ok = db.trajets.insertOne({ usager_id: "U00001", duree_min: 12, test_validation: true });
print("Insertion valide :", ok.acknowledged);
db.trajets.deleteOne({ _id: ok.insertedId });

// ============================ R2. TRANSACTIONS ============================
// Necessite un replica set (partie 5) : les transactions s'appuient sur l'oplog.
function transfert(de, vers, montant) {
  const session = db.getMongo().startSession();
  const usagers = session.getDatabase("velocite").usagers;
  session.startTransaction({ readConcern: { level: "snapshot" }, writeConcern: { w: "majority" } });
  try {
    const debit = usagers.updateOne({ _id: de, porte_monnaie: { $gte: montant } },
                                    { $inc: { porte_monnaie: -montant } });
    if (debit.modifiedCount !== 1) throw new Error("solde insuffisant pour " + de);
    const credit = usagers.updateOne({ _id: vers }, { $inc: { porte_monnaie: montant } });
    if (credit.modifiedCount !== 1) throw new Error("beneficiaire introuvable : " + vers);
    session.commitTransaction();
    print("Transaction validee :", de, "->", vers, montant, "EUR");
  } catch (e) {
    session.abortTransaction();
    print("Transaction annulee :", e.message);
  } finally { session.endSession(); }
}
const solde = id => db.usagers.findOne({ _id: id }, { porte_monnaie: 1 }).porte_monnaie;
print("Avant :", solde("U00001"), solde("U00002"));          // 16.55  45.83
transfert("U00001", "U00002", 10);
print("Apres :", solde("U00001"), solde("U00002"));          // 6.550000000000001  55.83
print("Avant :", solde("U00021"), solde("U00002"));          // 2.68  55.83
transfert("U00021", "U00002", 10);                           // annulee : solde insuffisant
print("Apres :", solde("U00021"), solde("U00002"));          // inchanges

// ============================ R3. FONCTIONS DE FENETRE ============================
printjson(db.trajets.aggregate([
  { $match: { "depart.station_id": "ST014" } },
  { $group: { _id: { $dateTrunc: { date: "$depart.date", unit: "day" } }, departs: { $sum: 1 } } },
  { $setWindowFields: {
      sortBy: { _id: 1 },
      output: { moyenne_mobile_7j: { $avg: "$departs", window: { documents: [-6, 0] } } } } },
  { $project: { _id: 0, jour: "$_id", departs: 1, moyenne_mobile_7j: { $round: ["$moyenne_mobile_7j", 2] } } },
  { $limit: 10 }
]).toArray());
// Variante robuste aux jours sans depart : $densify sur le jour, puis window: { range: [-6, 0], unit: "day" }

// ============================ R4 (b). COLLECTIONS TIME SERIES ============================
db.dispo_ts.drop(); db.dispo_classique.drop();
db.createCollection("dispo_ts", { timeseries: { timeField: "ts", metaField: "station_id", granularity: "minutes" } });
db.createCollection("dispo_classique");

const stations = db.stations.find({ _id: { $ne: "ST121" } }, { capacite: 1 }).toArray();   // 120 stations
const debut = ISODate("2025-06-02T00:00:00Z").getTime();
const nbReleves = 7 * 24 * 12;                                 // une semaine, toutes les 5 minutes = 2016
let lot = [], total = 0;
for (let k = 0; k < nbReleves; k++) {
  const ts = new Date(debut + k * 300000);
  const h = ts.getUTCHours() + ts.getUTCMinutes() / 60;
  const creux = Math.exp(-((h - 8) ** 2) / 2) + Math.exp(-((h - 18) ** 2) / 2);   // stations videes aux heures de pointe
  for (const s of stations) {
    const velos = Math.max(0, Math.round(s.capacite * (0.6 - 0.4 * creux) + (Math.random() - 0.5) * 4));
    lot.push({ ts: ts, station_id: s._id, velos_dispo: Math.min(velos, s.capacite), capacite: s.capacite });
  }
  if (lot.length >= 10000) {
    db.dispo_ts.insertMany(lot); db.dispo_classique.insertMany(lot.map(d => ({ ...d })));
    total += lot.length; lot = [];
  }
}
if (lot.length) { db.dispo_ts.insertMany(lot); db.dispo_classique.insertMany(lot); total += lot.length; }
print("Releves inseres :", total);                            // 241 920

// Comparaison de la taille sur disque
function taille(nom) {
  const s = db.getCollection(nom).aggregate([{ $collStats: { storageStats: {} } }]).next().storageStats;
  return { collection: nom, storageSize_Mo: (s.storageSize / 1048576).toFixed(2),
           totalIndexSize_Mo: (s.totalIndexSize / 1048576).toFixed(2) };
}
printjson([taille("dispo_ts"), taille("dispo_classique")]);

// Meme requete sur les deux collections : moyenne horaire des velos disponibles a ST014 le 2 juin
const pipelineHoraire = [
  { $match: { station_id: "ST014", ts: { $gte: ISODate("2025-06-02T00:00:00Z"), $lt: ISODate("2025-06-03T00:00:00Z") } } },
  { $group: { _id: { $dateTrunc: { date: "$ts", unit: "hour" } }, moyenne: { $avg: "$velos_dispo" } } },
  { $sort: { _id: 1 } }
];
["dispo_ts", "dispo_classique"].forEach(nom => {
  const t0 = Date.now();
  const r = db.getCollection(nom).aggregate(pipelineHoraire).toArray();
  print(nom, ":", r.length, "heures,", Date.now() - t0, "ms");
});
