// =====================================================================
// partie6.js -- Preparation pour l'apprentissage automatique (projet VeloCite)
// Groupe : Berkehan Kocak, Ahmad Hussein
// A lancer sur la base nettoyee : mongosh --file partie6.js
// La partie 6.2 est dans le notebook partie6_ml.ipynb.
// =====================================================================
db = db.getSiblingDB("velocite");

// 6.1 Une ligne par trajet nettoye, variables explicatives + cible duree_min
db.trajets.aggregate([
  { $match: { duree_min: { $gt: 0 }, distance_km: { $gt: 0 } } },          // exclut les distances inconnues (null)
  { $lookup: { from: "usagers", localField: "usager_id", foreignField: "_id", as: "u" } },
  { $unwind: "$u" },
  { $lookup: { from: "stations", localField: "depart.station_id", foreignField: "_id", as: "st" } },
  { $unwind: "$st" },
  { $project: {
      _id: 1,
      heure: { $hour: "$depart.date" },                // 0-23 (UTC)
      jour_semaine: { $dayOfWeek: "$depart.date" },    // 1 = dimanche ... 7 = samedi
      mois: { $month: "$depart.date" },
      type_velo: "$velo.type",
      meteo: 1,
      distance_km: 1,
      formule: "$u.abonnement.formule",
      age: "$u.age",                                   // absent pour 165 usagers : impute dans le notebook
      quartier_depart: "$st.quartier",
      duree_min: 1 } },
  { $out: "ml_trajets" }
]);
print("ml_trajets :", db.ml_trajets.countDocuments());   // 199708
printjson(db.ml_trajets.findOne());

// Export CSV (dans le terminal) :
// $ mongoexport --db=velocite --collection=ml_trajets --type=csv \
//     --fields=heure,jour_semaine,mois,type_velo,meteo,distance_km,formule,age,quartier_depart,duree_min \
//     --out=ml_trajets.csv
