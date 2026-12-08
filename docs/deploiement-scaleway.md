# Déploiement de test sur Scaleway (Serverless Containers)

Objectif : mettre APEX en ligne **pour le tester**, branché sur la base Supabase actuelle (Irlande).
La prod finale (monorepo PHARBEX + Supabase Paris) se fera plus tard, avec un nouveau conteneur.

Coût attendu : **0 €** tant qu'on reste dans le palier gratuit mensuel
(400 000 Go·s et 200 000 vCPU·s ; avec 1 Go de mémoire ≈ 110 h de fonctionnement par mois).
Avec « minimum 0 instance », le conteneur s'éteint quand personne ne l'utilise.

---

## 0. Prérequis (une seule fois)

1. Compte Scaleway créé, moyen de paiement ajouté (exigé même pour le gratuit).
2. **Alerte de facturation** : Console → *Billing* → *Budget / Consumption alerts* → alerte à 5 €.
3. **Clé d'API** : Console → *IAM* → *API keys* → *Generate API key*.
   Garder l'*Access Key* et la *Secret Key* (la Secret Key ne s'affiche qu'une fois).
4. Docker Desktop lancé sur le PC.

## 1. Créer le registre d'images

Console → *Container Registry* → *Create namespace*
- Région : **Paris (fr-par)**
- Nom : `apex-test` (exemple)
- Visibilité : **Privé**

## 2. Construire et envoyer l'image

Depuis le dossier APEX, dans PowerShell :

```powershell
docker build --platform linux/amd64 -t rg.fr-par.scw.cloud/apex-test/apex:test .
```

```powershell
$env:SCW_SECRET_KEY | docker login rg.fr-par.scw.cloud/apex-test -u nologin --password-stdin
```

(mettre d'abord la Secret Key dans `$env:SCW_SECRET_KEY`, ou la coller quand Docker la demande
en lançant `docker login rg.fr-par.scw.cloud/apex-test -u nologin`)

```powershell
docker push rg.fr-par.scw.cloud/apex-test/apex:test
```

`--platform linux/amd64` est obligatoire : Scaleway exécute les conteneurs en amd64.

## 3. Créer le conteneur

Console → *Serverless* → *Containers* → *Create namespace* (fr-par, nom `apex-test`),
puis *Deploy container* :

| Réglage | Valeur |
|---|---|
| Image | Scaleway Container Registry → `apex-test/apex:test` |
| Port | `3000` |
| Mémoire | 1024 Mo (le vCPU suit automatiquement) |
| Instances min / max | **0** / **1** |
| Timeout | 300 s (les gros imports prennent du temps) |
| Privacy | Public |

### Variables d'environnement

Variables **normales** :

| Nom | Valeur |
|---|---|
| `AUTH_TRUST_HOST` | `true` |
| `AUTH_URL` | à remplir à l'étape 4 (adresse du conteneur) |

Variables **secrètes** (*Secret environment variables*) — copier depuis le `.env` local :

| Nom | Valeur |
|---|---|
| `DATABASE_URL` | URL du pooler Supabase, port **6543** (mode transaction) |
| `DIRECT_URL` | URL Supabase port **5432** (pas utilisée par l'app, mais à garder cohérente) |
| `DATABASE_CA_CERT` | **le contenu** du fichier `certs/supabase-ca.crt` (de `-----BEGIN CERTIFICATE-----` à `-----END CERTIFICATE-----` inclus) |
| `AUTH_SECRET` | une nouvelle valeur : `npx auth secret` (ne pas réutiliser celle du local) |

Pour copier le certificat dans le presse-papiers :

```powershell
Get-Content certs\supabase-ca.crt -Raw | Set-Clipboard
```

L'envoi d'e-mails n'est pas encore branché dans l'app : aucune variable SMTP à mettre pour le test.

## 4. Renseigner l'adresse publique

1. Une fois déployé, le conteneur a une adresse du type
   `https://apextest-xxxxxxxx-apex.functions.fnc.fr-par.scw.cloud`.
2. Mettre cette adresse dans `AUTH_URL` (sans `/` final), puis *Deploy* à nouveau.

## 5. Vérifier

- Ouvrir l'adresse → la page de connexion s'affiche.
- Se connecter avec son compte super admin → tableau de bord OK.
- Premier accès après une pause : quelques secondes d'attente (démarrage à froid, normal avec min 0).
- Tester un import (UGA, plans) : vérifier qu'il passe en ligne aussi.
- En cas d'erreur : onglet *Logs* du conteneur (Cockpit).

## 6. Mettre à jour après une modification du code

```powershell
docker build --platform linux/amd64 -t rg.fr-par.scw.cloud/apex-test/apex:test .
```

```powershell
docker push rg.fr-par.scw.cloud/apex-test/apex:test
```

Puis dans la console : conteneur → *Deploy* (redéploie la dernière image).

## 7. Fin du test

- Supprimer le conteneur (ou le laisser à 0 instance min) : il ne doit pas rester branché sur
  la base Irlande une fois la prod lancée.
- Supprimer l'image du registre si on ne s'en sert plus (stockage facturé ≈ 0,03 €/Go/mois).

## Pour la future prod PHARBEX (rappel)

- Image construite depuis la **racine du monorepo** (un seul lockfile) : Dockerfile à adapter.
- `DATABASE_URL` / `DIRECT_URL` vers le **nouveau projet Supabase Paris** (+ son certificat).
- Nouveau `AUTH_SECRET`, `AUTH_URL` = domaine de prod.
- Conteneur neuf avec **min 1 instance** (pas de démarrage à froid pour les utilisateurs).
