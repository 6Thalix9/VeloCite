db = db.getSiblingDB("velocite");

// 1. Coordonnees inversees (station hors de Lyon)
print("Coordonnees inversees, avant :", db.stations.countDocuments({ "position.coordinates.0": { $gt: 5 } }));
db.stations.updateMany(
  { "position.coordinates.0": { $gt: 5 } },
  [{ $set: { "position.coordinates": { $reverseArray: "$position.coordinates" } } }]
);
print("Coordonnees inversees, apres :", db.stations.countDocuments({ "position.coordinates.0": { $gt: 5 } }));

// 2. Capacite stockee en texte
print("Capacite en texte, avant :", db.stations.countDocuments({ capacite: { $type: "string" } }));
db.stations.updateMany(
  { capacite: { $type: "string" } },
  [{ $set: { capacite: { $toInt: "$capacite" } } }]
);
print("Capacite en texte, apres :", db.stations.countDocuments({ capacite: { $type: "string" } }));

// 3. Age stocke en texte
print("Age en texte, avant :", db.usagers.countDocuments({ age: { $type: "string" } }));
db.usagers.updateMany(
  { age: { $type: "string" } },
  [{ $set: { age: { $toInt: "$age" } } }]
);
print("Age en texte, apres :", db.usagers.countDocuments({ age: { $type: "string" } }));
