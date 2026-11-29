# Fiche projet QQlock

> À lire en premier par tous les agents. À tenir à jour quand une décision importante est prise.
> Dernière mise à jour : 29/11/2026 (mini-horloge, main par main, corrections des tests de Vince).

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
- **Horloge :**
  - affichage façon table de poker vue de dessus ;
  - sons (1 minute, compte à rebours, changement de niveau, pause) et annonces vocales en français ;
  - écran TV séparé, plein écran, anti-veille ;
  - annuler / rétablir (Ctrl+Z) ;
  - **mini-horloge fixe** (niveau, temps, blindes, bouton pause) en haut des onglets Structure, Joueurs & tables et Payout : l'organisateur garde l'horloge sous les yeux ;
  - **main par main à la bulle** : proposé automatiquement à la bulle (ou bouton ✋), horloge en pause, temps retiré une fois par tour complet (1 min par défaut, réglable 1/2/3 min dans ⚙ Réglages), une case par table, sortie automatique « Dans l'argent ! » quand la bulle éclate. Pas encore fait : l'égalité si deux joueurs sautent dans la même main.
- **Structure :**
  - niveaux et pauses modifiables, notes de pause (retrait des jetons) ;
  - antes à partir d'un niveau ;
  - générateur manuel, et assistant qui part du nombre de joueurs, de la durée maximale et du rythme, avec une alerte si la durée est trop courte ou trop longue.
- **Format :**
  - buy-in, tapis, frais, prix ajouté ;
  - recaves avec fin des recaves à un niveau, addon ;
  - bounty KO / PKO, activable ou non.
  - Un tournoi neuf démarre en freezeout (sans recave, addon ni bounty).
- **Joueurs :**
  - base de joueurs mémorisés (renommer, fusionner) ;
  - placement aléatoire sur plusieurs tables, rééquilibrage, table finale ;
  - QQlock demande qui a éliminé qui (même sans bounty) ; le dernier joueur ne peut pas être éliminé.
- **Payout :**
  - pourcentages, places payées conseillées (environ 15 %) ;
  - arrondi au multiple de 5 € qui respecte exactement le prizepool, le 1er touchant toujours au moins autant que le 2e ;
  - deal ICM (jusqu'à 18 joueurs restants), chip chop ou négocié, avec fin du tournoi aux tapis.
- **Club :**
  - accueil (reprendre, chiffres du club, derniers tournois) et liste des tournois ;
  - page Joueurs avec bilans, et fiches joueurs (victoires, places payées, ROI, recaves, KO, bête noire, forme) ;
  - saisons avec barèmes de points (les KO comptent même sans bounty) ;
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
- **Big Blind Ante et « somme laissée en jeu » après un deal : mis de côté** tant qu'il n'y a pas de demande.
- Après un deal, le choix par défaut est de terminer le tournoi avec un classement selon les tapis.
- Navigation en deux niveaux : **Club** (Accueil, Tournois, Joueurs, Saisons, Modèles) et **Tournoi** (Horloge, Structure, Joueurs & tables, Payout).

## Feuille de route (dans l'ordre)
1. Tester en vraie soirée et corriger ce qui coince.
2. Mettre en ligne (GitHub Pages), puis rendre l'appli installable sur téléphone.
3. Vérifier la marque, puis la déposer à l'INPI (classes 9 et 41).
4. Page vitrine, puis offre payante « QQlock Club ».
5. Plus tard : comptes et synchronisation (télécommande sur téléphone, vue joueurs par QR code).

## Pistes business (non décidées)
- **Freemium :** gratuit jusqu'à 10 joueurs, sans publicité.
- **Offre « QQlock Club » :** 3,99 €/mois ou 35 €/an (offre fondateurs : 69 € à vie), avec sauvegarde en ligne, plusieurs appareils, lien public pour les joueurs et personnalisation aux couleurs du club.
- **Prix des concurrents relevés le 29/11/2026 :**
  - Shuffle Up and Deal! : gratuit, puis de 9,99 $ à 59,99 $/mois ;
  - Poker Timer : télécommande à 4,99 $/mois ;
  - The Tournament Director : environ 40 $ (Windows) ;
  - Blind Valet : formule gratuite, puis payant.

## Points sensibles connus
- **Jeux d'argent :** QQlock calcule des prizepools et des gains en euros. La réglementation française du poker d'argent est stricte (ANJ, cercles de jeux, parties privées). C'est à éclaircir avant toute commercialisation.
- **Données :** tout est dans le navigateur, donc risque de perte. Les noms des joueurs sont des données personnelles (RGPD) dès qu'il y a un serveur.
- **Marque :** recherche INPI du 28/11/2026, aucune marque « QQlock ». La marque la plus proche est « qlock », de QLOCKTWO (horloges design, classe 14).

## Où suivre le projet
- **Tableau de bord** (feuille de route, idées, aperçu en direct) : https://claude.ai/artifact/4DhJXyf9NAwgy6gJh6LLCP
- **L'équipe (agents) :**
  - **Jeff** (`qqlock-idees`) : produit et veille ;
  - **Fiffou** (`qqlock-poker`) : expert poker et tournois ;
  - **Maître Armor** (`qqlock-juriste`) : droit ;
  - **Elon** (`qqlock-business`) : business et marketing ;
  - **Vince** (`qqlock-testeur`) : tests.
