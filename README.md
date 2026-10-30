# Luna — Assistente Virtual IA (Standalone Gemini)

Assistente virtual inteligente com chat integrado, mascote animado e suporte a contexto de página, alimentado pela API do Google Gemini (Free Tier).

Projeto standalone ideal para desenvolvimento, testes, prototipagem e documentação de interfaces conversacionais.

## Prévia

| Neutra | Hover (feliz) | Triste (sem acesso) |
|---|---|---|
| ![Luna neutra](docs/images/reacao-neutra.webp) | ![Luna hover](docs/images/reacao-hover.webp) | ![Luna triste](docs/images/reacao-triste.webp) |

---

## Recursos e Comportamentos

### 1. Mascote Animado
- **Aparência:** Forma squircle com cantos orgânicos, corpo branco (`#FFFFFF`) com sombreamento suave, detalhes e olhos em Azul Corporativo (`#2C4563`) e Verde Vibrante (`#6BBE37`), além de sombra dinâmica projetada.
- **Entrada animada:** Salta da borda com efeito de gravidade e quique elástico (*squash & stretch*), acena e exibe partículas antes das saudações.
- **Olhar autônomo:** Alterna entre acompanhar o cursor e realizar movimentos de exploração, com piscadas aleatórias e olhar reflexivo ao processar respostas.
- **Reação ao hover:** Olhos em arco, bochechas coradas e pulo suave.
- **Modo sono e despertar por clique:** Após 75 segundos de inatividade, a mascote adormece. Movimentar o mouse não a acorda; ela desperta apenas com um clique.
- **Mensagens proativas:** Exibe periodicamente um balão lateral oferecendo ajuda quando o chat está fechado.
- **Expressões ao abrir e fechar:** Alterna entre animações de abertura (`spin`, `jump`, `jelly`, `pop`, `wave`) e despedidas (`byebye`, `bow`, `nod`).

### 2. Interface do Chat
- **Design limpo:** Scrollbar minimalista, foco do campo de entrada em azul claro (`#93C5FD`) e avatar da mascote nas mensagens.
- **Sugestões rápidas:** Botões clicáveis no topo da conversa para perguntas frequentes.
- **Digitação fluida:** Efeito máquina de escrever (*typewriter*), indicador animado de digitação, envio com `Enter` e fechamento com `Esc` ou botão `×`.
- **Acessibilidade:** Suporte nativo a `prefers-reduced-motion`.

---

## Segurança

1. **Chave protegida no backend:** A chave de API nunca é enviada ao navegador; o frontend se comunica apenas com `POST /api/chat`.
2. **Criptografia em trânsito (TLS):** Chamadas entre o servidor Node.js e a API do Google usam HTTPS.
3. **Bloqueio de arquivos sensíveis:** O servidor estático possui whitelist restrita; tentativas de acesso a `.env`, `server.js` ou `package.json` retornam `404 Not Found`.
4. **Proteção de versionamento:** `.gitignore` impede o commit de arquivos `.env`.

---

## Otimizações para o Free Tier

Para lidar com o limite de **15 RPM (Requisições por Minuto)** do plano gratuito do Google Gemini:

1. **Cache LRU em memória:** Perguntas frequentes e saudações são respondidas diretamente da memória sem consumir cota da API.
2. **Janela de contexto compacta:** Histórico limitado às últimas 6 mensagens truncadas em 600 caracteres.
3. **Budget zero para pensamento oculto (`thinkingBudget: 0`):** Evita consumo de tokens intermediários em modelos Gemini Flash.
4. **Fila com retentativa automática (`429` Backoff):** Em caso de `429 (Too Many Requests)`, o servidor aguarda e retenta automaticamente.

---

## Suporte a Páginas Específicas (`pageContext`)

A Luna pode ser incorporada em páginas específicas e responder estritamente sobre o assunto daquela página:

```html
<script>
  window.MascotChatConfig = {
    title: "Luna",
    pageContext: "Esta página trata exclusivamente do assunto X com os valores e regras Y."
  };
</script>
<script src="http://localhost:8080/mascot-chat.js"></script>
```

---

## Paleta de Cores

| Elemento | Nome da Cor | Hexadecimal |
|---|---|---|
| Marca e Cabeçalhos | Azul Corporativo | `#2C4563` |
| Destaques e Ações | Verde Vibrante | `#6BBE37` |
| Textos Secundários | Cinza Corporativo | `#64748B` / `#A8A8A8` |
| Superfície / Mascote | Branco Puro | `#FFFFFF` |
| Fundo da Aplicação | Fundo Neutro | `#F8FAFC` |

---

## Estrutura de Arquivos

```
luna-ia/
├── public/                 # Frontend servido pelo servidor
│   ├── index.html          # Página demonstrativa
│   ├── css/mascot-chat.css # Estilos, paleta, sombras e animações
│   └── js/mascot-chat.js   # Lógica da mascote, sono, reações e chat
├── server.js               # Servidor HTTP nativo, cache LRU e proxy Gemini
├── api/                    # Índices RAG e scripts geradores
│   ├── indice-ia.json
│   ├── indice-institucional.json
│   ├── gerar-indice.py
│   └── gerar-indice-institucional.py
├── docs/                   # Documentação das fontes externas
│   ├── fonte-calendario.md
│   └── fonte-institucional.md
├── ap/gerar-indice.js      # Gerador de índice (JS)
├── Dockerfile
├── docker-compose.yml
├── run.sh
├── luna.service
├── nginx-luna.snippet.conf # Snippet de proxy reverso para o backend
├── ci-luna.yml             # Exemplo de pipeline CI/CD
├── DEPLOY.md               # Guia de deploy
├── .env.example            # Modelo para configuração de variáveis
├── package.json
├── .gitignore
└── README.md
```

---

## Como Executar Localmente

### Pré-requisitos
- Node.js versão 18 ou superior.

### Passo a passo
1. Acesse a pasta do projeto:
   ```bash
   cd luna-ia
   ```
2. Crie o arquivo `.env` a partir do modelo e adicione sua chave do Google Gemini:
   ```bash
   cp .env.example .env
   ```
   ```ini
   GEMINI_API_KEY=sua_chave_gemini_aqui
   GEMINI_MODEL=gemini-flash-latest
   PORT=8080
   ```
3. Inicie o servidor:
   ```bash
   npm start
   # ou: node server.js
   ```
4. Acesse no navegador: `http://localhost:8080`

---

## Opções Customizáveis (`window.MascotChatConfig`)

| Propriedade | Padrão | Descrição |
|---|---|---|
| `title` | `"Luna"` | Título no topo da janela de conversa. |
| `greeting` | `"Olá! Sou a Luna..."` | Mensagem inicial de acolhimento. |
| `pageContext` | `""` | Instruções ou dados específicos da página atual. |
| `endpoint` | `"/api/chat"` | URL do backend que realiza a ponte segura com o Gemini. |
| `sleepAfterMs` | `75000` | Tempo de inatividade em ms para adormecer (1min 15s). |
| `nudgeIntervalMs` | `40000` | Intervalo para exibir balão proativo de ajuda. |
