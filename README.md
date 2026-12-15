# BL Studio

Logiciel de stream complet : overlays animés, alertes, bot, chat unifié, mini-jeux et multistream
Twitch + TikTok (vertical) + YouTube. BL Studio s'ouvre dans sa propre fenêtre ; OBS tourne en arrière-plan
et sert de moteur vidéo.

## Installer

1. Télécharge **BL-Studio-Setup.exe** depuis la [dernière version](../../releases/latest).
2. Double-clique dessus, puis **Installer**. Si Windows affiche « Windows a protégé votre ordinateur » :
   **Informations complémentaires → Exécuter quand même** (l'installeur n'est pas signé).

Sans l'exe : télécharge **install.ps1**, clic droit → **Exécuter avec PowerShell**.
Relancer l'installeur plus tard met BL Studio à jour sans toucher à tes réglages.

L'installeur ajoute ce qui manque (OBS Studio, plugins Aitum Vertical et Multistream, Node.js, Python, ffmpeg),
installe BL Studio dans `%USERPROFILE%\BLStudio`, configure OBS puis ouvre BL Studio.

## Lancer BL Studio

Le raccourci **BL Studio** du bureau (`BLStudio.exe`) démarre le BL Hub, lance OBS réduit près de l'horloge
et ouvre la fenêtre BL Studio. L'icône BL Studio près de l'horloge rouvre la fenêtre ou quitte tout.
Pour voir OBS lui-même (réglages vidéo, dock Aitum), double-clique son icône près de l'horloge.
Le panneau reste aussi disponible en dock dans OBS, comme avant.

## Premiers réglages

Dans la fenêtre **BL Studio** :

- **Identité** : logo, nom de la chaîne, réseaux, puis « Appliquer partout ».
- **DA & animations** : choisis un pack ou compose ta DA (thème, police, style des widgets, fond, transition).
- **Connexions** : Twitch (bouton « Se connecter »), pseudo TikTok, chaîne YouTube. Les pages de connexion s'ouvrent dans ton navigateur habituel.
  La connexion Twitch suffit pour diffuser : BL Studio récupère ta clé de stream et la règle dans OBS tout seul
  (si tu étais déjà connecté avant cette version, reconnecte-toi une fois).
- **Simple / Complet** (en bas à droite) : le mode Simple ne garde que l'essentiel et un accueil guidé ; le mode Complet montre tout.
- **Avant le live** : vérification automatique (OBS, micro, scène de départ, disque, débit, Twitch, titre) avec un bouton pour corriger chaque point, ou tout d'un coup.
- **Automatisations** : règles « quand… alors… » en plusieurs étapes (attente, hasard, textes avec {user}, {message}…). Déclencheurs : live, scène, heure, follow, abonnement, bits, raid, don, récompense de points de chaîne, commande ou mot du chat, premier message. Actions : scène, micro, source, filtre, transition, enregistrement, replay, message dans le chat, son, voix. Export et import.
- **Voix** : lecture à voix haute des événements (phrase et minimum réglables par type) et des messages du chat (tous, abonnés, ou commande `!dis`), voix, vitesse, mots refusés, file d'attente.
- **Assistant de connexion** (Accueil, Connexions) : OBS, Twitch, TikTok, YouTube et dons, une étape à la fois. Twitch se branche en un clic (pseudo, clé de stream dans OBS et réseaux sociaux réglés tout seuls) ; chaque saisie est nettoyée et vérifiée, avec la cause précise en cas d'échec.
- **Assistant des clés de stream** (Diffusion) : Twitch en un clic (clé récupérée et posée dans OBS), TikTok par Restream ou en direct, YouTube et autres sorties pas à pas, avec lecture de l'état dans OBS.
- **Voix locale** (Voix) : voix française calculée sur le PC (sherpa-onnx, voix Piper siwis, CC BY 4.0), téléchargée à la demande, hors ligne.
- **Format vertical** (Enregistrement) : enregistrement et replay du canevas vertical. Le bouton « Marquer ce moment » pose un marqueur Twitch et un chapitre dans l'enregistrement.
- **Vigie** : surveille aussi la saturation du PC et le retard de rendu d'OBS ; la télécommande s'appaire par QR code ; le journal du chat est rangé dans une base SQLite ; TikTok remonte abonnements, super fans, questions et arrivées.
- **Inspecteur de la Régie** : pour la source choisie, placement complet (position, taille, rotation, rognage, ancrage, cadre, mélange, opacité, retournement, ordre), tous ses réglages sans ouvrir OBS, ses filtres (ajout, réglage, ordre), son (volume, balance, décalage, écoute, pistes), lecture des médias, transition propre à la scène, copie vers d'autres scènes, vues en grand ; annuler et rétablir, grille et zones sûres.
- **Studio de la Régie** : étalonnage (luminosité, contraste, saturation, teinte, netteté), ambiances en un clic, fond vert, formes (rond, coins arrondis, bords doux, vignette), défilement, modèles de filtres ; animations d'entrée, de sortie et d'attention, poses animées ; effets de son (voix claire, radio, coupe-bruit, limiteur, égaliseur, baisse sous la voix, fondus) avec vu-mètre ; séquences d'actions par scène ; aimantation aux autres sources.
- **Formules de live** (Infos du live) : titre, catégorie, tags, description, DA et scène de départ appliqués en un clic ; Twitch est mis à jour directement, le texte pour YouTube et TikTok est prêt à coller. Douze DA de plus (Esport, Cosmos, Halloween, Noël, Plage, Cocon, Kawaii, Glamour, Glacier, Jour de match, Manga, Plateau télé).
- **Lancer le live** (Infos du live) : vérification, formule, diffusion et annonce Discord en un clic.
- **YouTube en écriture** (Réglages, Connexions) : titre et description du live changés par l'API officielle, avec ton propre identifiant Google.
- **Annonce Discord** : message envoyé par le webhook de ton salon, à la demande ou depuis une automatisation.
- **Planning des lives** : rappel 15 minutes avant, formule appliquée à l'heure, inscription au planning Twitch.
- **Moments forts** (Enregistrement) : replay, clip et marqueur gardés quand le chat s'emballe ou sur un gros événement.
- **Bilan détaillé** (Analyse) : courbe, meilleur moment du chat, plus bavards, moments marqués avec leurs horodatages.
- **Mes DA** : la DA du moment gardée sous un nom et réutilisable dans les formules.
- **OBS Studio ou Streamlabs Desktop** (Connexions) : BL Studio pilote les scènes, sources, overlays, le son, le live et l'enregistrement dans les deux ; canevas vertical, filtres, transitions et clé de stream restent réservés à OBS.
- **TikTok en direct depuis OBS** (Diffusion) : compte TikTok relié une fois par l'accès LIVE de Streamlabs ; « Lancer le live » crée le live TikTok (titre, catégorie), récupère serveur et clé et les range dans OBS ; avec Streamlabs Desktop, Meld, XSplit, PRISM ou un autre logiciel, BL Studio crée le live et affiche serveur et clé à coller. Voie non officielle, soumise à l'accord de TikTok pour ton compte.
- **Sauvegarde complète** (Profils) : réglages de l'appli et du Hub, points et historique, sans jeton ni clé.
- **Roues et dés** (Mini-jeux) : plusieurs roues enregistrées, mode élimination (la case tirée disparaît), lancer de 1 à 6 dés (d4 à d100), chacun avec sa touche Stream Deck. Touches Stream Deck aussi pour garder un moment fort et appliquer une formule.
- **Widgets** : l'objectif peut se compter tout seul pendant le live (follows, abonnements, bits, dons, diamants, raids, likes) et le compte à rebours peut viser le prochain live du planning (`to=next`).
- **Annonce Discord automatique** : option pour annoncer tout seul quand un live démarre.
- **Passage à l'appli** : une installation faite avant l'appli la reçoit par la mise à jour automatique. Au premier démarrage, le Hub pose le raccourci « BL Studio » sur le bureau et dans le menu Démarrer (l'ancien raccourci qui ouvrait OBS est redirigé, un raccourci fait à la main est laissé tel quel) et l'annonce dans le dock. OBS, ses scènes, le dock et le script ne changent pas.
- **Réglages partagés** : le dock d'OBS et la fenêtre de l'appli sont deux navigateurs ; le Hub garde une copie commune des réglages de la page (`hub/data/studio-local.json`) pour que les automatisations, formules, DA et bureaux soient les mêmes des deux côtés. À la première mise en commun, le dock fait foi et ce qui est remplacé est gardé dans un fichier `hub/data/reglages-….json`, restaurable depuis Profils. Une seule fenêtre exécute les règles, dock et appli compris.
- **Déroulé du live** : les moments du live dans l'ordre, temps restant, alerte quand il est écoulé, changement de scène automatique.
- **Dispositions** (Régie) : range les sources en un clic (incrustation, côte à côte, grille…), avec annulation.
- **Thèmes** (Apparence) : huit thèmes d'interface en un clic.
- **Vigie** (Avant le live) : pendant le live, prévient si le micro reste coupé, si des images se perdent ou si le disque se remplit. Marqueur Twitch et raid de fin au même endroit.
- **Chat en un clic** (Modération) : mode lent, followers ou abonnés seulement, emotes seulement, vider le chat, annonce, mise en avant d'une chaîne ; préréglages Doux, Normal, Strict.
- **Bilan du dernier live** (Analyse) : texte prêt à coller après le live.
- **Modération** : le Hub refuse liens, mots interdits, majuscules, répétitions, rafales, symboles et messages trop longs ; sanctions graduées (suppression puis exclusion temporaire, jamais de bannissement définitif), `!permit pseudo`, test d'un message. Journal du chat gardé sur le PC, avec recherche et export.
- **Tirages au sort** : mot pour participer, tickets payés en points du bot, chance des abonnés, plusieurs gagnants, retirage, annonce dans le chat.
- **Demandes de musique** : `!sr lien YouTube`, file d'attente, prix en points, limites par personne et par durée, `!skip` pour les modérateurs.
- **Analyse** : meilleurs jours, heures, durées et catégories de tes lives, tendance récente, export tableur.
- **Clip Twitch** : bouton dans Enregistrement et étape d'automatisation.
- **Sondages et prédictions** : lancer, suivre et clore un sondage ou une prédiction Twitch, avec modèles gardés (chaîne affiliée ou partenaire).
- **Télécommande** : page pour téléphone sur le même Wi-Fi (scènes, micros, enregistrement, replay, sons), éteinte par défaut, appairage par code à 6 chiffres.
- **Pistes audio séparées** (page Enregistrement) : chaque source sur sa piste, pistes gardées dans l'enregistrement.
- **Accessibilité** : contraste renforcé, police très lisible, boutons plus grands, repère du clavier épais, animations coupées, lecture à voix haute des messages, aide des raccourcis (touche ?).
- **Mon bureau** : tes propres fenêtres (chat, événements, chiffres, objectif, aperçu, scènes, son, bouton d'action, compte à rebours, notes, texte, image, page web), à placer, redimensionner et styler librement ; courbe des spectateurs, top du chat, dernier événement, musique en cours ; plusieurs bureaux, modèles prêts, fenêtres détachables, export et import d'un bureau, verrouillage, plein écran.
- **Scènes** : mur de vignettes en direct ; favorites, couleurs de repère, recherche, tri, taille, vue en liste ; renommer, dupliquer, supprimer ; mode préparation, transition et durée ; touches 1 à 9, flèches, F2 ; annonces pour lecteur d'écran et contraste renforcé.
- **Régie** : l'équivalent de la fenêtre d'OBS dans l'appli : aperçu en direct du 16:9 et du vertical TikTok, scènes (création comprise), sources des deux images (ajouter un écran, une fenêtre, un jeu, une webcam, une image, un texte… ; déplacer et redimensionner à la souris ; ordre ; réglages), son, enregistrement, photo de l'écran, santé d'OBS.
- **Filtres** : filtres d'OBS par source (bruit, fond vert, couleurs, rognage…), ajout, ordre et tous leurs réglages.
- **Enregistrement** : enregistrer, pause, couper le fichier, chapitres, replay instantané, caméra virtuelle, mode studio, santé d'OBS.
- **Vidéo et encodage** : taille de l'image, images par seconde, débit, dossier, format et qualité des enregistrements.
- **Raccourcis** : une touche pour une scène, un micro, l'enregistrement, le replay, une page ou un raccourci d'OBS (fenêtre BL Studio au premier plan).
- **Profils et sauvegarde** : profils et collections de scènes d'OBS ; sauvegarde et restauration des réglages de l'appli dans un fichier.
- **Barre rapide** : en bas de chaque page, les scènes, les micros, l'enregistrement et le replay à un clic. La recherche (Ctrl+K) lance aussi ces actions.
- **Onglets** : à glisser pour changer l'ordre, clic droit pour monter, descendre ou masquer ; Alt+1 à 4 change d'espace, Alt+flèche d'onglet.
- **Infos du live** : titre et catégorie Twitch changés depuis l'appli, avec préréglages et numéro de live automatique (`{n}`, `{jour}`, `{date}`).
- **Visuels** : atelier d'images aux couleurs de ta DA (écran d'attente, bannière hors ligne, planning, miniature, bannière de profil, panneau Twitch), export PNG.
- **Statistiques** : chaque live d'au moins 5 minutes est résumé (durée, pic, moyenne, messages, follows, abonnements, dons), avec export CSV.
- **Outils** : minuteur, chronomètre, moments à retenir, liste « avant de lancer », tirage au sort, bloc-notes.
- **Apparence** : couleur d'accent, fond, taille d'affichage, espacement, onglets en panneau à gauche ou en haut, largeur du panneau, onglets affichés, police, place de la barre des espaces, page d'ouverture.
- **Diffusion** : pour TikTok, un seul champ : tu colles ta clé et BL Studio règle le reste, puis TikTok part avec « Lancer le live ».
  Clé **Restream** (tu connectes TikTok chez Restream) : à coller une seule fois. Clé **TikTok** directe : URL du serveur une fois, puis la clé avant chaque live.
  La clé YouTube se colle dans le dock **Aitum Multistream**.

## Mises à jour

BL Studio vérifie les nouvelles versions au démarrage puis toutes les 6 heures et les installe tout seul,
jamais pendant un live. Tes réglages, jetons, points et ton logo sont conservés.
Réglage dans **Connexions → Mises à jour**.

## Publier une version (mainteneur)

```
python outils/publier.py 1.1.0 "Ce qui change"
```
