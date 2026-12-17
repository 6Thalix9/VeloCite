// =====================================================================
// partie1.js -- Mise en place et exploration (projet VeloCite)
// Groupe : Berkehan Kocak, Ahmad Hussein
// Lancement : mongosh --file partie1.js
// (La generation se fait avant, dans le terminal : mongosh --file generer_velocite.js)
// =====================================================================
db = db.getSiblingDB("velocite");

// ---- 1.1 Verification de la generation ----
print("Collections :", db.getCollectionNames().sort().join(", "));       // avis, stations, trajets, usagers
print("Trajets electriques :", db.trajets.countDocuments({ "velo.type": "electrique" }));  // 70117
print("Avis a 5 etoiles :", db.avis.countDocuments({ note: 5 }));                          // 957
["stations", "usagers", "trajets", "avis"].forEach(c =>
  print("  " + c + " : " + db.getCollection(c).countDocuments() + " documents"));

// ---- 1.2 Indices de problemes de qualite (complement de l'onglet Schema de Compass) ----
// Types presents pour quelques champs sensibles
function typesDe(coll, champ) {
  return db.getCollection(coll).aggregate([
    { $group: { _id: { $type: "$" + champ }, n: { $sum: 1 } } },
    { $sort: { n: -1 } }
  ]).toArray();
}
print("\nTypes de stations.capacite :"); printjson(typesDe("stations", "capacite"));
print("Types de usagers.age :");        printjson(typesDe("usagers", "age"));
print("Valeurs de usagers.ville :");
printjson(db.usagers.aggregate([{ $group: { _id: "$ville", n: { $sum: 1 } } }, { $sort: { n: -1 } }]).toArray());
print("Longitudes hors de Lyon (> 5) :");
printjson(db.stations.find({ "position.coordinates.0": { $gt: 5 } }, { nom: 1, position: 1 }).toArray());

// ---- 1.3 Schema : champs principaux de chaque collection (aide au dessin) ----
["stations", "usagers", "trajets", "avis"].forEach(c => {
  print("\n" + c + " : " + Object.keys(db.getCollection(c).findOne()).join(", "));
});
