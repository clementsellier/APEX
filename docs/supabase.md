# Base de données sur Supabase

APEX n'utilise de Supabase que la **base PostgreSQL** : l'authentification reste gérée par
Auth.js et l'accès aux données passe par Prisma. Les clés d'API Supabase (`anon`,
`service_role`) ne sont donc **pas nécessaires** et ne doivent pas être ajoutées au projet.

## 1. Créer le projet

1. Sur [supabase.com](https://supabase.com), créer un projet dans une **région européenne**
   (Paris `eu-west-3` de préférence, sinon Francfort) — données nominatives de médecins (RGPD).
2. Choisir un **mot de passe de base de données** long et le ranger dans un gestionnaire de
   mots de passe : il fait partie des URL de connexion.
3. Plan **Pro** recommandé hors démo : le plan gratuit met le projet en pause après une semaine
   sans activité et n'a pas de sauvegarde quotidienne.

## 2. Récupérer les URL de connexion

Bouton **Connect** du projet → onglet **ORMs** (ou _Connection string_) :

| Variable       | Connexion Supabase   | Port | Utilisée par                |
| -------------- | -------------------- | ---- | --------------------------- |
| `DATABASE_URL` | _Transaction pooler_ | 6543 | l'application (requêtes)    |
| `DIRECT_URL`   | _Session pooler_     | 5432 | Prisma (migrations, Studio) |

> La _Direct connection_ de Supabase n'est joignable qu'en IPv6 : sur la plupart des réseaux
> (box, entreprise), utiliser le **Session pooler** pour `DIRECT_URL`.

Remplacer `[YOUR-PASSWORD]` par le mot de passe et ajouter `?sslmode=require` à la fin.

## 3. Vérifier le serveur (SSL)

Supabase chiffre les connexions avec sa propre autorité de certification. Pour que
l'application vérifie qu'elle parle bien à Supabase :

1. **Database → Settings → SSL Configuration → Download certificate**.
2. Enregistrer le fichier sous `certs/supabase-ca.crt` (dossier ignoré par Git).
3. Optionnel : activer **Enforce SSL on incoming connections**.

## 4. Configurer `.env`

```dotenv
DATABASE_URL="postgresql://postgres.<projet>:<mot-de-passe>@aws-0-eu-west-3.pooler.supabase.com:6543/postgres?sslmode=require"
DIRECT_URL="postgresql://postgres.<projet>:<mot-de-passe>@aws-0-eu-west-3.pooler.supabase.com:5432/postgres?sslmode=require"
DATABASE_CA_CERT="certs/supabase-ca.crt"
```

Garder les lignes locales en commentaire pour pouvoir revenir à la base Docker.
Le fichier `.env` n'est jamais commité.

## 5. Créer les tables

```powershell
npm run db:deploy
```

Applique les migrations existantes (`prisma migrate deploy`), sans rien générer ni effacer.
À relancer après chaque nouvelle migration, avant de déployer l'application.

## 6. Charger les données

- **Données réelles** : back-office → **Données** (PDS, qualifications, utilisateurs, plans)
  et **Carte** (découpage UGA et sectorisation du client). Le super admin peut aussi charger
  la carte d'un client depuis **Super admin → Clients → fiche du client**.
- **Démo** (base vide uniquement) : le seed **efface toute la base** ; il refuse de tourner sur
  une base distante sans autorisation explicite :

  ```powershell
  $env:ALLOW_REMOTE_SEED = "1"; npm run db:seed; Remove-Item Env:ALLOW_REMOTE_SEED
  ```

## 7. Sécurité

- **API automatique de Supabase** : le schéma `public` est exposé par défaut via l'API REST
  (PostgREST). La migration `enable_row_level_security` active le RLS sur toutes les tables,
  **sans politique** : cette API ne peut ni lire ni écrire. Prisma, qui se connecte avec le
  rôle propriétaire des tables, n'est pas concerné. Pour aller plus loin, l'API peut être
  désactivée : **Settings → Data API**.
- **Accès** : limiter les membres de l'organisation Supabase ; activer la double
  authentification sur les comptes.
- **Mot de passe** : en cas de fuite, le changer dans **Database → Settings** puis mettre à jour
  les deux URL.

## 8. Clients et cloisonnement

- **Migrations `client_admin_roles` et `clients_and_rls`** : l'ancien rôle `ADMIN` devient
  `CLIENT_ADMIN` ; les admins sans client deviennent `SUPER_ADMIN`. Une table `Client` est créée ;
  les cycles, PDS et utilisateurs sans client sont rattachés au client existant (ou à `CL01`,
  « Client par défaut », à renommer ensuite dans **Super admin → Clients**).
- **RLS en lecture** : la migration crée le rôle `apex_reader` (sans connexion, lecture seule) et
  l'accorde au compte qui l'exécute (`postgres` sur Supabase). L'affichage des plans passe par ce
  rôle, avec le client de l'utilisateur : la base ne renvoie que les lignes de ce client, même si
  un filtre manquait dans le code. Si la migration échoue sur `GRANT apex_reader`, l'exécuter avec
  le compte `postgres` (URL `DIRECT_URL`).
- **Carte par client** (migration `client_bricks`) : chaque client a son propre découpage (UGA
  ou zones) et sa propre sectorisation. Les zones existantes, auparavant communes, sont copiées
  pour chaque client lors de la migration (avec contours et KPI) : prévoir environ 30 Mo par
  client pour un découpage France détaillé.
- **Équipes par client et traçabilité** (migration `team_config_plan_audit`, en une transaction) :
  chaque client a ses propres équipes (les équipes existantes sont copiées pour chaque client) et
  leur configuration (qualifications et KPI affichés). Les plans portent leur client (nom unique
  par client) ; plans et cibles gardent la date et l'auteur de leur création et de leur dernière
  modification.
- **Connexion « en tant que »** : réservée au super admin (tous les clients) et aux admins client
  (leur client). Motif obligatoire, journal dans **Super admin → Journal**, 1 h au plus, jamais
  vers un super admin ni vers un compte ou un client inactif.

## Revenir à la base locale

Remettre l'URL locale dans `DATABASE_URL`, commenter `DIRECT_URL` et `DATABASE_CA_CERT`, puis
`npm run db:up`.
