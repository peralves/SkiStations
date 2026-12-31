# SkiStations

Carte des pistes de ski pour téléphone, utilisable sans réseau. Première station : **Isola 2000**.

- Carte 2D et relief 3D, pistes et remontées colorées selon le bulletin du jour
- Fiche de chaque piste : profil d'altitude, pente, damage, horaires, export GPX
- Itinéraire vers une piste, une remontée ou un parking, avec niveau maximum et option « sans téléski »
- Boucle composée automatiquement selon le temps disponible
- Position GPS : piste en cours, altitude, étape du parcours
- Chat de groupe chiffré, avec rattrapage des messages manqués
- Amis sur la carte, par lien de groupe, sans compte
- Statistiques par jour ou entre deux dates : pistes reconnues, vitesses, dénivelé, pistes en commun avec les amis
- Hauteur de neige, risque d'avalanche, météo
- Filtre des pistes sur la carte : nom, couleur, ouvertes, damées, pente, longueur
- Favoris et pistes faites, gardés sur le téléphone

## Lancer

Aucune compilation. Il faut seulement un serveur de fichiers :

```sh
npm start        # http://localhost:8000
npm test         # tests du calcul d'itinéraires et de la lecture du bulletin
npm run version  # à lancer après toute modification, avant de publier
```

`npm run version` met à jour l'empreinte dans `sw.js`. Sans elle, les téléphones gardent l'ancienne version ; un test le vérifie.

Le GPS et l'installation demandent une adresse `https` (ou `localhost`). Avec GitHub Pages : *Settings > Pages > Deploy from a branch > main / (root)*.

## Organisation

| Fichier | Rôle |
| --- | --- |
| `js/app.js` | écrans, commandes, GPS |
| `js/carte.js` | carte MapLibre : style et couches |
| `js/relief.js` | tuiles d'altitude fabriquées sur place |
| `js/itineraire.js` | graphe du domaine, itinéraires et boucles |
| `js/journal.js` | trace GPS de chaque jour, dans IndexedDB |
| `js/analyse.js` | reconnaissance des pistes et remontées dans une trace |
| `js/stats.js` | graphiques |
| `js/chat.js` | conversation du groupe et synchronisation entre téléphones |
| `js/amis.js` | positions entre amis : chiffrement et relais MQTT |
| `js/poche.js` | mode poche : écran noir gardé actif pour que le GPS continue |
| `js/qr.js` | QR code d'invitation : affichage et lecture |
| `js/icones.js` | icônes des remontées |
| `js/bulletin.js` | lecture du bulletin de la station |
| `tools/build_station.py` | préparation des données d'une station |
| `data/` | données générées, à ne pas modifier à la main |

## Ajouter une station

Ajouter son entrée dans `STATIONS` (`tools/build_station.py`), lancer l'outil sur un extrait cartographique, puis `npm run version`. L'appli n'ouvre pour l'instant que la station indiquée par `STATION` dans `js/app.js`.

## Limites connues

- Le bulletin est lu à travers le service public `r.jina.ai`, car la page de la station refuse la lecture directe. S'il tombe, l'appli garde le dernier bulletin, puis affiche « État inconnu » après 18 heures.
- Le partage entre amis passe par deux relais MQTT publics et gratuits (EMQX, HiveMQ), sans garantie de service. Les messages sont chiffrés avec la clé du lien et ne sont pas conservés ; les relais voient les adresses IP et l'heure des messages. Toute personne qui a le lien peut suivre le groupe : pour changer, quitter et créer un nouveau groupe.
- Une page web ne reçoit plus le GPS quand le téléphone est verrouillé. Le mode poche garde l'écran actif, noir et verrouillé au toucher. Un vrai suivi écran éteint demanderait une appli native.
- Les durées sont des estimations.
- L'appli est indépendante de la station et ne remplace ni le balisage, ni les consignes des pisteurs.

## Sources et licences

- Pistes, remontées, routes, sommets : © contributeurs [OpenStreetMap](https://www.openstreetmap.org/copyright), licence ODbL. `data/isola-2000*.json` est une base dérivée, sous la même licence.
- Relief et bâtiments : IGN, RGE ALTI et BD TOPO, Licence Ouverte 2.0.
- Ces données ont été extraites du jeu déjà préparé par [theogoogle/isola-2000-map](https://github.com/theogoogle/isola-2000-map), dont les fonctions ont aussi inspiré ce projet. Son code n'est pas repris.
- [MapLibre GL JS](https://maplibre.org), licence BSD 3 clauses. [qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator), licence MIT. [jsQR](https://github.com/cozmo/jsQR), licence Apache 2.0. Polices Jost et Instrument Sans, licence OFL.
- Météo : [Open-Meteo](https://open-meteo.com), CC BY 4.0, usage non commercial.
