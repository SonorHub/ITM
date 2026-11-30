# Fiche projet QQlock

> À lire en premier par tous les agents. À tenir à jour quand une décision importante est prise.
> Dernière mise à jour : 30/11/2026 (« Club à lots », pas de bulle sans lot de soirée, saisons « meilleurs N résultats », saison en cours automatique, classements par année et « all time », fin des inscriptions, nouvelle page Saisons, calendrier et soirée type, groupes de joueurs).

## En une phrase
QQlock est une application web pour **organiser des tournois de poker entre amis et en club** : horloge des blindes, structure, inscriptions et placement aux tables, répartition des gains, saisons et statistiques des joueurs.

## Qui le porte
- L'organisateur est **français, n'est pas développeur**, et organise des tournois entre amis ou en club.
- On lui parle **simplement, en français, en le tutoyant**. Avant tout changement important, on **propose et on attend son accord**.
- Le code est écrit par Claude (Claude Code). Les agents **conseillent et ne modifient jamais le code**.

## Public visé
- **Aujourd'hui :** des parties privées entre amis (« home games »), de 6 à 30 joueurs environ.
- **Demain :** des clubs et associations de poker qui organisent des tournois réguliers avec un classement de saison.

## Ce que l'appli sait déjà faire
- **Deux types de club** (choisi au premier lancement, modifiable dans ⚙ Réglages) :
  - **avec argent** : buy-in, prizepool, payout, ICM, deal, bounty (un tournoi peut quand même être passé en freeroll ponctuellement) ;
  - **club à lots** (bars, associations, ligues façon Red Cactus) : uniquement des freerolls avec lots ; l'argent disparaît de toute l'appli (structure, onglet « Lots » au lieu de « Payout », accueil « lots remis », fiches joueurs sans gains ni ROI, saisons sans gains, liste des tournois sans prizepool). Rien n'est effacé quand on change de type.
- **Horloge :**
  - affichage façon table de poker vue de dessus ;
  - sons (1 minute, compte à rebours, changement de niveau, pause) et annonces vocales en français ;
  - écran TV séparé, plein écran, anti-veille ;
  - annuler / rétablir (Ctrl+Z) ;
  - sur téléphone et tablette : un petit libellé sous chaque bouton à pictogramme (Sons, Voix, Bulle, TV, Écran…) et des boutons d'au moins 44 px pour le doigt ;
  - **téléphone à l'horizontale (paysage)** : l'horloge tient dans l'écran sans défiler, les boutons passent à droite de la table ; le bouton plein écran est masqué là où il ne marche pas (iPhone) ;
  - **mini-horloge fixe** (niveau, temps, blindes, bouton pause) en haut des onglets Structure, Joueurs & tables et Payout : l'organisateur garde l'horloge sous les yeux ;
  - **main par main à la bulle** : proposé automatiquement à la bulle s'il reste au moins 2 tables (à une seule table il ne sert à rien ; le bouton ✋ reste disponible), horloge en pause, temps retiré une fois par tour complet (1 min par défaut, réglable 1/2/3 min dans ⚙ Réglages), une case par table. Quand la bulle éclate, l'horloge reste arrêtée le temps de régler la main (« Reprendre l'horloge »). Si deux joueurs ou plus sautent pendant le même tour, QQlock demande si c'était la même main, puis qui avait le plus de jetons au début de la main : il finit devant (même table ou non, règle maison simple).
- **Structure :**
  - niveaux et pauses modifiables, notes de pause (retrait des jetons) ;
  - **BB Ante** (une ante par table, payée par la grosse blinde, égale à la BB) à partir d'un niveau ;
  - générateur manuel, et assistant qui part du nombre de joueurs, de la durée maximale et du rythme, avec une alerte si la durée est trop courte ou trop longue.
- **Format :**
  - buy-in, tapis, frais, prix ajouté ;
  - **fin des inscriptions** (late reg) à un niveau, pause qui suit comprise : compte à rebours « Inscriptions : encore mm:ss » sur l'horloge et l'écran TV, annonce vocale à 5 minutes puis à la clôture, confirmation demandée pour inscrire quelqu'un après ;
  - recaves avec fin des recaves à un niveau, addon ;
  - bounty KO / PKO, activable ou non.
  - Un tournoi neuf démarre en freezeout (sans recave, addon ni bounty).
  - **Freeroll** (bars, associations) : tournoi gratuit sans argent ; l'organisateur écrit le lot de chaque place récompensée (onglet Payout), affiché sur l'horloge, l'écran TV et le classement. Si aucun lot de soirée n'est écrit (lots seulement en fin de saison), il n'y a ni bulle, ni main par main, ni « dans les lots » : l'horloge affiche « Pas de lot ce soir : on joue pour le classement de saison ». L'onglet Lots montre la saison du tournoi et ses lots de fin de saison ; un bouton « Utiliser ces lots à chaque soirée » enregistre les lots habituels de la saison, repris automatiquement par chaque nouveau tournoi (modifiables au cas par cas).
- **Joueurs :**
  - base de joueurs mémorisés (renommer, fusionner) ;
  - placement aléatoire sur plusieurs tables, rééquilibrage, table finale ;
  - QQlock demande qui a éliminé qui (même sans bounty) ; le dernier joueur ne peut pas être éliminé.
- **Payout :**
  - pourcentages, places payées conseillées (environ 15 %) ;
  - arrondi au multiple de 5 € qui respecte exactement le prizepool, le 1er touchant toujours au moins autant que le 2e ;
  - deal ICM (jusqu'à 18 joueurs restants), chip chop ou négocié, avec fin du tournoi aux tapis.
- **Club :**
  - accueil (reprendre, chiffres du club, derniers tournois) ;
  - liste des tournois : « En cours et à venir » en blocs, « Terminés » dans un tableau compact (date, joueurs, prizepool, vainqueur, saison ; clic sur la ligne pour ouvrir) ;
  - page Joueurs avec bilans, et fiches joueurs (victoires, places payées, ROI, recaves, KO, bête noire, forme) ;
  - **groupes de joueurs** (ex. « Famille » et « Collègues ») : bouton « 👥 Groupes » dans Saisons ; chaque groupe a ses saisons (une seule en cours par groupe), ses tournois et ses classements (saison, année, tous les tournois) ; nouveau tournoi : QQlock demande pour quel groupe ; Structure : menu Groupe ; accueil : une carte « prochaine soirée » par groupe ; fiche joueur unique avec filtre par groupe ; supprimer un groupe renvoie ses saisons et tournois dans le groupe principal. Avec un seul groupe, rien ne change ;
  - **préparer sa saison une fois, lancer chaque soirée en un clic** (fonctionnement des ligues de bar, vérifié par Fiffou) : dans Saisons → Réglages, carte **Calendrier** (tournois prévus, jour de la semaine, heure, première soirée ; les dates s'affichent, un clic saute une date — férié, bar fermé — qui ne compte pas) et carte **Soirée type** (« Utiliser le format du tournoi ouvert » : tapis, structure, fin des inscriptions… repris par chaque soirée). L'accueil affiche « 🃏 Saison · Soirée 2 / 16 — Mardi 1 décembre · 20 h → **Lancer la soirée** » : le tournoi est créé tout prêt (nom « Soirée 2 · mar. 1 déc. », format, lots, saison). Le choix « Nouveau tournoi » propose aussi la soirée type en premier ;
  - **une seule saison « en cours »** : chaque nouveau tournoi (y compris depuis un modèle) la rejoint automatiquement ; menu « Saison » dans la Structure du tournoi (option « Aucune ») ; « Terminer la saison » la fige (plus de nouveaux tournois), « Rouvrir » la remet en cours (une seule à la fois) ; les cases à cocher restent dans un bloc replié pour rattacher d'anciens tournois ;
  - **page Saisons** : barre du haut (nom, état « En cours / Terminée », avancement, choix de la saison, « Nouvelle »), trois sous-onglets **Classement** (podium des premiers avec leur lot de fin de saison, tableau pleine largeur **triable en cliquant sur une colonne**), **Réglages** (4 cartes : Calendrier, Barème, Lots de fin de saison, Lots de chaque soirée ; Terminer / Renommer / Supprimer à côté de l'état) et **Tournois inclus** (rattacher d'anciens tournois) ; sur téléphone, le classement masque les colonnes secondaires (places payées, gains, meilleure place, place moyenne), visibles dans la fiche joueur ;
  - Structure : le choix de la **saison** est au-dessus du Format ; l'**assistant de structure** se replie une fois la structure faite ; « Frais d'organisation / entrée » et « Bonus ajouté au prizepool » ;
  - Joueurs & tables : l'inscription d'abord, les réglages de tables ensuite ; **Importer / Tout exporter** sont dans ⚙ Réglages → Fichiers (un tournoi seul s'exporte depuis la liste) ;
  - onglet du tournoi renommé « **Lots de la soirée** » (ce que gagnent les joueurs de ce tournoi), à distinguer des « Lots de fin de saison » ;
  - **classements par année et « tous les tournois »** dans l'onglet Saisons : lecture seule, tous les tournois terminés de la période (avec ou sans saison), barème neutre « nb joueurs − place + 1 » ;
  - saisons avec barèmes de points (les KO comptent même sans bounty) et option **« meilleurs N résultats »** (seuls les N meilleurs tournois de chaque joueur comptent ; le total complet reste affiché en petit) ; **fin de saison** : nombre de tournois prévus (« 3 / 10 joués »), places récompensées et leurs lots, affichés dans le classement (« si la saison finissait aujourd'hui », puis « lot gagné ») ;
  - modèles de tournoi ;
  - export / import de sauvegarde.

## Technique (en bref)
- Site **100 % statique** : `index.html`, `styles.css`, `app.js`, polices locales.
- **Aucun serveur, aucun compte** : toutes les données sont dans le navigateur (localStorage). Les clés gardent le préfixe historique `chipclock.`.
- Code sur GitHub (dépôt public) : https://github.com/SonorHub/QQlock
- Aperçu local pendant le développement : http://localhost:8765 (serveur Python lancé par Claude Code).
- Toute idée qui demande un serveur ou des comptes doit être signalée comme telle : c'est un gros chantier.

## Identité (à respecter absolument)
- **Nom :** QQlock. « QQ », c'est une paire de dames au poker, et le nom joue sur « clock » (horloge).
- **Logo :** une horloge couronnée dont les aiguilles sont deux dames (Q♥ Q♠).
- **Nom écrit façon carte dorée :** le 1er Q en noir, « Qlock » en bordeaux.
- **Couleurs :** bordeaux (pourpre tirant sur le rouge-brun, **pas violet**) et or. Thème émeraude en option.
- **Ne jamais copier Blind Valet** (ni son orange et noir, ni sa mise en page, ni ses noms d'onglets). L'organisateur craint une accusation de plagiat. On peut s'inspirer des *fonctionnalités* des concurrents, jamais de leur *apparence*.

## Décisions déjà prises
- Les termes poker restent en français, sauf « Payout » (préféré à « Gains »). Buy-in, Prizepool, Addon et Bounty restent en anglais.
- L'ante de QQlock est une **BB Ante**, affichée comme telle. La « somme laissée en jeu » après un deal reste mise de côté.
- Égalité au main par main : départage au plus gros tapis de début de main, même à des tables différentes. La TDA n'a pas de règle pour deux tables différentes ; les WSOP et l'APL font un ex æquo avec partage des gains, gardé pour plus tard si on le demande. Blind Valet ne semble pas gérer ce cas.
- **Pas de sauvegarde de secours intermédiaire** (fichier automatique, copie en fin de tournoi) : la sauvegarde viendra avec les comptes par adresse mail. Ne plus la recommander.
- Partager / imprimer les résultats : à voir plus tard.
- **QQlock deviendra trilingue : français, anglais, espagnol** (Espagne et Amérique latine). L'interface reste en français pour l'instant ; chaque nouveau texte est écrit dès le départ dans les trois langues (outil `T(fr, en, es)` dans app.js). Le passage complet au trilingue (anciens textes, voix, dates, monnaie, choix de langue) se fera après la mise en ligne. À vérifier avant : marché hispanophone (Elon) et droit espagnol du jeu (Maître Armor).
- Après un deal, le choix par défaut est de terminer le tournoi avec un classement selon les tapis.
- QQlock distingue nettement les clubs **avec argent** et les **clubs à lots** : un bar en freeroll ne voit jamais d'argent dans l'appli.
- Navigation en deux niveaux : **Club** (Accueil, Tournois, Joueurs, Saisons, Modèles) et **Tournoi** (Horloge, Structure, Joueurs & tables, Payout).

## Feuille de route (dans l'ordre)
1. Tester en vraie soirée et corriger ce qui coince.
2. ✅ **Fait le 30/11/2026** : en ligne sur https://sonorhub.github.io/QQlock/ (GitHub Pages), installable sur téléphone (PWA : icône QQ, plein écran) et utilisable hors connexion. Les données restent propres à chaque appareil (transfert par ⚙ Réglages → Fichiers). Avant d'en parler publiquement : mentions légales / CGU et vérification de la marque.
3. Vérifier la marque, puis la déposer à l'INPI (classes 9 et 41).
4. Page vitrine, puis offre payante « QQlock Club ».
5. Plus tard : comptes avec adresse mail (sauvegarde en ligne de toutes les données) et synchronisation (télécommande sur téléphone, vue joueurs par QR code).

## Pistes business (non décidées)
- **Freemium :** gratuit jusqu'à 10 joueurs, sans publicité.
- **Offre « QQlock Club » :** 3,99 €/mois ou 35 €/an (offre fondateurs : 69 € à vie), avec sauvegarde en ligne, plusieurs appareils, lien public pour les joueurs et personnalisation aux couleurs du club.
- **Recommandation d'Elon (29/11/2026, non décidée) :** freemium où l'appli locale reste gratuite et complète, **sans limite de joueurs** ; « QQlock Club » payant (cloud, synchronisation, lien public, personnalisation) seulement après les comptes ; offre fondateurs plafonnée (50 à 100 places, ou 3 ans) plutôt qu'« à vie » ; page vitrine avec liste d'attente puis 5 à 10 clubs pilotes avant de développer les comptes.
- **Prix des concurrents (relevés par Elon le 29/11/2026) :**
  - Shuffle Up and Deal! : gratuit, puis à partir de 13,99 £/mois ;
  - Poker Timer : 2,99 $ ou 9,99 $/mois (à l'année) ;
  - The Tournament Director : environ 40 $ (Windows) ;
  - Blind Valet : gratuit jusqu'à 9 joueurs, puis 8,99 / 14,99 / 59,99 €/mois (plus de 40 langues, dont l'espagnol) ;
  - Poker Home Games : interface en français, anglais, allemand et espagnol ;
  - **achats uniques sans abonnement** (BlindClock, PokerTimer à environ 6,99 $) : ils pèsent sur l'idée d'un abonnement.
- **Marché hispanophone (étude d'Elon, 29/11/2026, à confirmer) :**
  - des clubs avec classement de saison existent (Espagne, Chili, Argentine, Colombie) ;
  - une simple horloge en espagnol existe déjà (Holdem.es Poker Clock, etc.) : QQlock doit se distinguer par le classement de saison, les fiches joueurs, le payout, l'ICM et le main par main ;
  - piste : lancement gratuit partout, offre payante d'abord en Europe, prix par région en Amérique latine plus tard (moyens de paiement, TVA) ; 5 à 10 clubs pilotes en Espagne et au Chili ;
  - à faire valider par Maître Armor : droit du jeu en Espagne et en Amérique latine, TVA pour vendre hors d'Europe.

## Points sensibles connus
- **Freeroll et « conso obligatoire » :** exiger un achat (boisson) pour jouer un tournoi avec lots peut être vu comme une mise. À faire valider par Maître Armor avant de promouvoir le mode freeroll auprès des bars.
- **Jeux d'argent :** QQlock calcule des prizepools et des gains en euros. La réglementation française du poker d'argent est stricte (ANJ, cercles de jeux, parties privées). C'est à éclaircir avant toute commercialisation.
- **Données :** tout est dans le navigateur, donc risque de perte. Les noms des joueurs sont des données personnelles (RGPD) dès qu'il y a un serveur.
- **Marque :** recherche INPI du 28/11/2026, aucune marque « QQlock ». La marque la plus proche est « qlock », de QLOCKTWO (horloges design, classe 14).

## Où suivre le projet
- **Tableau de bord** (feuille de route, idées, aperçu en direct) : https://claude.ai/artifact/4DhJXyf9NAwgy6gJh6LLCP
- Dans le tableau de bord, les agents ont **accès au web** (connecteur Parallel Search de l'organisateur) : outils chercherWeb et lirePageWeb. Toujours citer ses sources.
- Les conversations avec les agents sont **rangées par sujet** (un sujet = une conversation, titré automatiquement). Un sujet réglé est « clos » avec une conclusion, que l'agent garde en mémoire pour ses sujets suivants.
- **L'équipe (agents) :**
  - **Jeff** (`qqlock-idees`) : produit et veille ;
  - **Fiffou** (`qqlock-poker`) : expert poker et tournois ;
  - **Maître Armor** (`qqlock-juriste`) : droit ;
  - **Elon** (`qqlock-business`) : business et marketing ;
  - **Vince** (`qqlock-testeur`) : tests.
