# Luna — Guia de Deploy do Backend

O widget da Luna consome o endpoint **`POST /api/chat`**. Para funcionar em produção, é necessário rodar o backend Node.js e configurar um proxy reverso no nginx.

```
Navegador -> nginx (site estático) --/api/chat--> container "luna" (Node :8080) -> Gemini API
```

---

## 1. Rodar localmente (desenvolvimento)

```bash
cp .env.example .env      # preencha GEMINI_API_KEY
node server.js            # http://127.0.0.1:8080
```

---

## 2. Rodar com Docker

```bash
cp .env.example .env      # preencha GEMINI_API_KEY
docker compose up -d --build
docker compose logs -f luna
```

Ou manualmente:

```bash
docker build -t luna:latest .
docker run -d --name luna --restart unless-stopped \
  --env-file .env -p 8080:8080 luna:latest
```

- A imagem roda como usuário **não-root**, com `HOST=0.0.0.0` e healthcheck.
- Restrinja a porta `8080` no firewall do host apenas ao IP do nginx. **Nunca** exponha diretamente à internet.

---

## 3. Rodar sem Docker (systemd)

Para um host com Node 18+ (sem Docker), copie `server.js`, `package.json`, `api/` e `public/` para `/opt/luna`, crie `/etc/luna/luna.env` (com `GEMINI_API_KEY`) e instale o unit:

```bash
sudo install -d -o luna -g luna /opt/luna /etc/luna
sudo cp server.js package.json /opt/luna/ && sudo cp -r api public /opt/luna/
sudo cp .env /etc/luna/luna.env             # permissão 600
sudo cp luna.service /etc/systemd/system/luna.service
sudo systemctl daemon-reload && sudo systemctl enable --now luna
systemctl status luna --no-pager
```

O unit `luna.service` roda como usuário `luna`, reinicia em falha e aplica restrições de segurança ao processo.

---

## 4. Proxy no nginx

No bloco `server {}` do seu virtual host, adicione o conteúdo de `nginx-luna.snippet.conf`:

```nginx
location = /api/chat {
    proxy_pass http://LUNA_HOST:8080/api/chat;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_read_timeout 30s;
}
```

Substitua `LUNA_HOST` pelo endereço do host onde o backend está rodando. Como o widget usa caminho *same-origin* (`/api/chat`), não há problemas de CORS no navegador.

---

## 5. Pipeline CI/CD (opcional)

`ci-luna.yml` contém um exemplo de pipeline para build da imagem Docker e deploy via SSH. Defina as variáveis de CI (`LUNA_SSH_HOST`, `LUNA_SSH_USER`, `SSH_PRIVATE_KEY`) como protegidas/mascaradas no seu provedor de CI.

---

## 6. Chave da API e Free Tier

- `GEMINI_API_KEY` deve ficar **apenas** no `.env` do host (nunca no Git).
- Modelo padrão: `gemini-flash-latest`. O servidor inclui cache LRU, rate-limit por IP, histórico compacto (`6 x 600` chars), `maxOutputTokens: 300`, `thinkingBudget: 0` e retry/backoff em `429`.
