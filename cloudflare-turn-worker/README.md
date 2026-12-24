# Relais TURN Cloudflare pour Regarder ensemble

Ce Worker génère des identifiants TURN temporaires. La clé secrète Cloudflare reste uniquement dans les secrets du Worker ; le navigateur ne reçoit que les identifiants temporaires.

## Déploiement

1. Dans le tableau de bord Cloudflare, ouvre **Realtime > TURN Server** et crée une clé TURN. Garde son identifiant et son secret privés.
2. Depuis ce dossier, connecte Wrangler à ton compte puis enregistre les deux secrets :

   ```powershell
   npx wrangler login
   npx wrangler secret put TURN_KEY_ID
   npx wrangler secret put TURN_KEY_API_TOKEN
   ```

   `TURN_KEY_API_TOKEN` désigne le secret retourné lors de la création de la clé TURN, pas un jeton API Cloudflare général.

3. Déploie le Worker :

   ```powershell
   npx wrangler deploy
   ```

4. Copie l’URL `workers.dev` affichée par Wrangler et remplace `''` dans la déclaration `WATCH_PARTY_TURN_CREDENTIALS_URL` de `V100.html` par l’URL complète se terminant par `/turn-credentials`, par exemple `https://nom-du-worker.sous-domaine.workers.dev/turn-credentials`. Publie ensuite le site.

Le Worker autorise le domaine PenguStream et `localhost` pour le développement local. Il limite les demandes par adresse IP (20 par minute, limite approximative par emplacement Cloudflare). Le service requiert le HTTPS en production. La vérification `Origin` protège le navigateur contre les appels cross-origin, mais n’authentifie pas les appelants : la limite de débit reste une protection anti-abus approximative, pas une garantie contre des appels distribués.

## Vérification

Les tests locaux utilisent le runner intégré à Node.js :

```powershell
node --test test/worker.test.mjs
```

Le Worker ne peut pas fournir de relais tant que la clé TURN n’a pas été créée, que ses deux secrets ne sont pas configurés et que son URL n’est pas renseignée dans le site. Ne mets jamais le secret TURN dans `V100.html`, GitHub ou le navigateur.
