// =====================================================================
// partie5.js -- Administration et replication (projet VeloCite, macOS)
// Groupe : Berkehan Kocak, Ahmad Hussein
// Cette partie melange commandes du TERMINAL (en commentaire, prefixees par $)
// et commandes mongosh. Les blocs se lancent un par un, dans l'ordre.
// =====================================================================

// ============================ 5.1 SAUVEGARDE ============================
// $ mongodump --db=velocite --archive=velocite_propre.archive.gz --gzip
db = db.getSiblingDB("velocite");
print("avis avant suppression :", db.avis.countDocuments());     // 3000
db.avis.drop();
print("avis apres suppression :", db.avis.countDocuments());     // 0 (collection absente)
// $ mongorestore --archive=velocite_propre.archive.gz --gzip --nsInclude="velocite.avis"
// puis, dans mongosh :
// db.avis.countDocuments()      // 3000
// db.avis.getIndexes()          // l'index texte de 3.3 est restaure avec la collection

// ============================ 5.2 SECURITE ============================
// 1) Compte administrateur (avant d'activer l'authentification)
const admin = db.getSiblingDB("admin");
admin.createUser({ user: "admin", pwd: passwordPrompt(), roles: ["root"] });
// 2) Trois comptes au moindre privilege
admin.createUser({ user: "app_velocite", pwd: passwordPrompt(),
                   roles: [{ role: "readWrite", db: "velocite" }] });
admin.createUser({ user: "analyste", pwd: passwordPrompt(),
                   roles: [{ role: "read", db: "velocite" }] });
admin.createUser({ user: "sauvegarde", pwd: passwordPrompt(),
                   roles: [{ role: "backup", db: "admin" }, { role: "restore", db: "admin" }] });
// 3) Activer l'authentification : dans /opt/homebrew/etc/mongod.conf (Mac Apple Silicon,
//    /usr/local/etc/mongod.conf sur Mac Intel) ajouter :
//      security:
//        authorization: enabled
// $ brew services restart mongodb-community
// 4) Demonstrations (une capture par compte) :
// $ mongosh "mongodb://app_velocite@localhost:27017/velocite?authSource=admin"
//     db.trajets.findOne()                         -> OK
//     db.avis.insertOne({ note: 5, test: true })   -> OK (puis deleteOne)
//     db.getSiblingDB("admin").getUsers()          -> MongoServerError: not authorized
// $ mongosh "mongodb://analyste@localhost:27017/velocite?authSource=admin"
//     db.stations.countDocuments()                 -> 121
//     db.stations.insertOne({ _id: "TEST" })       -> MongoServerError: not authorized on velocite to execute command { insert: ...
// $ mongodump --uri="mongodb://sauvegarde@localhost:27017/?authSource=admin" --db=velocite --archive=test.gz --gzip  -> OK
// $ mongosh "mongodb://sauvegarde@localhost:27017/velocite?authSource=admin"
//     db.usagers.updateOne({ _id: "U00001" }, { $set: { age: 99 } }) -> not authorized
// $ mongosh velocite                  (sans identifiants)
//     db.trajets.findOne()                         -> MongoServerError: requires authentication

// ============================ 5.3 REPLICATION ============================
// Trois mongod locaux (sans authentification, sur d'autres ports que le serveur principal) :
// $ mkdir -p ~/rs/n1 ~/rs/n2 ~/rs/n3
// $ mongod --replSet rs0 --port 27018 --dbpath ~/rs/n1 --bind_ip localhost --fork --logpath ~/rs/n1.log
// $ mongod --replSet rs0 --port 27019 --dbpath ~/rs/n2 --bind_ip localhost --fork --logpath ~/rs/n2.log
// $ mongod --replSet rs0 --port 27020 --dbpath ~/rs/n3 --bind_ip localhost --fork --logpath ~/rs/n3.log
// $ mongosh --port 27018
rs.initiate({ _id: "rs0", members: [
  { _id: 0, host: "localhost:27018" },
  { _id: 1, host: "localhost:27019" },
  { _id: 2, host: "localhost:27020" } ] });
rs.status().members.forEach(m => print(m.name, m.stateStr));   // 1 PRIMARY, 2 SECONDARY
// Restauration de la base nettoyee dans le replica set :
// $ mongorestore --uri="mongodb://localhost:27018,localhost:27019,localhost:27020/?replicaSet=rs0" \
//       --archive=velocite_propre.archive.gz --gzip

// Terminal 2 : insertions en continu (retryWrites est actif par defaut avec une URI de replica set)
// $ mongosh "mongodb://localhost:27018,localhost:27019,localhost:27020/velocite?replicaSet=rs0"
let i = 0;
while (i < 300) {
  try {
    db.trajets.insertOne({ usager_id: "U00001", velo: { id: "V0001", type: "mecanique" },
      depart: { station_id: "ST001", date: new Date() }, arrivee: { station_id: "ST002", date: new Date() },
      duree_min: 5, distance_km: 1.2, prix: 0, meteo: "soleil", test_replication: true });
    i++; print(i, "->", db.hello().primary);
  } catch (e) { print("erreur pendant l'election :", e.message); }
  sleep(200);
}
// Terminal 3 : arret du primary pendant les insertions
// $ mongosh --port 27018 --eval 'db.getSiblingDB("admin").shutdownServer()'
// Observation : rs.status() depuis un autre membre -> nouveau PRIMARY elu en quelques secondes
// Redemarrage de l'ancien primary :
// $ mongod --replSet rs0 --port 27018 --dbpath ~/rs/n1 --bind_ip localhost --fork --logpath ~/rs/n1.log
// $ mongosh --port 27018
//     rs.status().members.forEach(m => print(m.name, m.stateStr))   -> localhost:27018 SECONDARY
//     db.getMongo().setReadPref("secondary")
//     db.getSiblingDB("velocite").trajets.countDocuments({ test_replication: true })   -> 300 (rattrapage)

// ============================ 5.4 SHARDING (reflexion) ============================
// Cle proposee : { ville: 1, usager_id: 1 } (champ ville a ajouter dans trajets)
// sh.shardCollection("velocite.trajets", { ville: 1, usager_id: 1 })
// Mauvaise cle : { "depart.date": 1 } (croissante -> toutes les ecritures sur le dernier chunk)
