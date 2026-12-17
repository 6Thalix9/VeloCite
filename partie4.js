// =====================================================================
// partie4.js -- Modelisation et indexation (projet VeloCite)
// Groupe : Berkehan Kocak, Ahmad Hussein
// A lancer sur la base nettoyee : mongosh --file partie4.js
// 4.1 (critique du modele) est une reponse redigee : voir le rapport.
// =====================================================================
db = db.getSiblingDB("velocite");

// Resume d'un explain("executionStats") : les 5 indicateurs du tableau du rapport
function stats(curseurExplique) {
  const e = curseurExplique.explain("executionStats");
  const s = e.executionStats;
  const stages = [];
  (function parcours(n) { if (!n) return; stages.push(n.stage); parcours(n.inputStage);
    (n.inputStages || []).forEach(parcours); })(e.queryPlanner.winningPlan.queryPlan || e.queryPlanner.winningPlan);
  return { stages: stages.join(" <- "), totalKeysExamined: s.totalKeysExamined,
           totalDocsExamined: s.totalDocsExamined, nReturned: s.nReturned,
           executionTimeMillis: s.executionTimeMillis };
}
function avantApres(titre, requete, index) {
  print("\n=== " + titre);
  print("Avant :"); printjson(stats(requete()));
  db.getCollection(index.coll).createIndex(index.cle);
  print("Apres index " + JSON.stringify(index.cle) + " :"); printjson(stats(requete()));
}

// ============================ 4.2 INDEX ET PREUVE DE LEUR EFFET ============================
// Q1 (2.1 c) trajets electriques > 30 min sous la pluie : egalite, egalite, intervalle (ESR)
avantApres("Q1 - 2.1 c",
  () => db.trajets.find({ meteo: "pluie", "velo.type": "electrique", duree_min: { $gt: 30 } }),
  { coll: "trajets", cle: { meteo: 1, "velo.type": 1, duree_min: 1 } });

// Q2 (2.1 f) trajets avec un incident "freins" : index multicle sur un tableau
avantApres("Q2 - 2.1 f",
  () => db.trajets.find({ "incidents.type": "freins" }),
  { coll: "trajets", cle: { "incidents.type": 1 } });

// Q3 (2.1 g) 10 plus longs trajets de janvier, AVEC TRI : le champ trie precede l'intervalle (ESR)
avantApres("Q3 - 2.1 g (tri)",
  () => db.trajets.find({ "depart.date": { $gte: ISODate("2025-01-01T00:00:00Z"), $lt: ISODate("2025-02-01T00:00:00Z") } })
          .sort({ distance_km: -1 }).limit(10),
  { coll: "trajets", cle: { distance_km: -1, "depart.date": 1 } });

// Q4 (2.1 h) 3e page des avis a 1 etoile, du plus recent au plus ancien (tri)
avantApres("Q4 - 2.1 h (tri)",
  () => db.avis.find({ note: 1 }).sort({ date: -1 }).skip(40).limit(20),
  { coll: "avis", cle: { note: 1, date: -1 } });

// ============================ 4.3 REGLE ESR ============================
// "les trajets en velo electrique d'un usager donne, du plus recent au plus ancien"
const q43 = () => db.trajets.find({ usager_id: "U00042", "velo.type": "electrique" }).sort({ "depart.date": -1 });
db.trajets.createIndex({ usager_id: 1, "velo.type": 1, "depart.date": -1 }, { name: "esr_usager_type_date" });
db.trajets.createIndex({ "depart.date": -1, usager_id: 1, "velo.type": 1 }, { name: "sre_date_usager_type" });
print("\n=== 4.3 Index A (E, E, S) :"); printjson(stats(q43().hint("esr_usager_type_date")));
print("=== 4.3 Index B (S, E, E) :");   printjson(stats(q43().hint("sre_date_usager_type")));
// Variante C (E, S, E) pour comparaison : examine tous les trajets de l'usager
db.trajets.createIndex({ usager_id: 1, "depart.date": -1, "velo.type": 1 }, { name: "ese_usager_date_type" });
print("=== 4.3 Index C (E, S, E) :");   printjson(stats(q43().hint("ese_usager_date_type")));

// ============================ 4.4 INDEX PARTICULIERS ============================
// Index unique sur l'email (echoue avec E11000 si le nettoyage 2.3 n'a pas ete fait)
try {
  print("\n4.4 unique email :", db.usagers.createIndex({ email: 1 }, { unique: true }));
} catch (e) { print("4.4 ERREUR :", e.message); }
// Index sur les badges : multikey car badges est un tableau
db.usagers.createIndex({ badges: 1 });
const ex = db.usagers.find({ badges: "écolo" }).explain();
print("Index badges multikey :", JSON.stringify(ex.queryPlanner.winningPlan).includes('"isMultiKey":true'));

// ============================ 4.5 COUT ============================
print("\n4.5 totalIndexSize(trajets) :", (db.trajets.totalIndexSize() / 1024 / 1024).toFixed(1), "Mo");
printjson(db.trajets.stats().indexSizes);
// Nettoyage des index non retenus pour la production (voir rapport) :
// db.trajets.dropIndex("sre_date_usager_type");
// db.trajets.dropIndex("ese_usager_date_type");
// db.trajets.dropIndex({ meteo: 1, "velo.type": 1, duree_min: 1 });
// db.trajets.dropIndex({ distance_km: -1, "depart.date": 1 });
