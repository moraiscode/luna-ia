/*
 * Mascote branco estilo Mochi (CFN) + Chat de IA com UI/UX aprimorada.
 *
 * Paleta Oficial CFN:
 *   Azul Corporativo: #2C4563
 *   Verde Vibrante:   #6BBE37
 *   Cinza Texto:      #A8A8A8
 *
 * Funcionalidades:
 * - Olhar autônomo e orgânico.
 * - Adormece após ociosidade e SÓ ACORDA AO CLICAR NELE.
 * - Se o usuário estiver ativo na página sem interagir com o mascote,
 *   ele exibe de tempos em tempos balões amigáveis convidando para tirar dúvidas.
 * - Sugestões rápidas de início de conversa e animação expandir/encolher.
 */
(function () {
  "use strict";

  var defaultEndpoint = (window.location.protocol === "file:")
    ? "http://127.0.0.1:8080/api/chat"
    : (window.location.port === "8080" || window.location.port === "")
      ? "/api/chat"
      : "http://127.0.0.1:8080/api/chat";

  var cfg = Object.assign(
    {
      endpoint: defaultEndpoint,
      title: "Luna Nutri IA",
      greeting: "Olá! Sou a Luna do CFN. Tem alguma dúvida sobre nutrição, resoluções ou orientações?",
      placeholder: "Digite sua dúvida aqui...",
      bubbleDelayMs: 1400,
      sleepAfterMs: 180000,         // 180s (3 min) sem atividade para adormecer
      nudgeIntervalMs: 40000,       // Intervalo entre convites de ajuda
      quickChips: [
        { text: "Abrir chamado (GLPI)", icon: "ph-lifebuoy" },
        { text: "Calendário e Eventos", icon: "ph-calendar-dots" },
        { text: "Como emitir CRN?",     icon: "ph-identification-card" },
        { text: "Tabela de honorários", icon: "ph-scales" },
        { text: "Código de Ética",      icon: "ph-shield-check" }
      ]
    },
    window.MascotChatConfig || {}
  );

  var history = [];
  var reduceMotion = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  // Registra interação no log interno (intranetLog) e no Google Analytics (gtag)
  function track(tipo, dados, gaEvent) {
    try { if (window.intranetLog) window.intranetLog.registrar(tipo, dados || {}); } catch (_) {}
    try {
      if (typeof window.gtag === "function") {
        window.gtag("event", gaEvent || tipo.replace(/-/g, "_"), dados || {});
      }
    } catch (_) {}
  }

  function el(tag, attrs, children) {
    var node = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) {
      if (k === "text") node.textContent = attrs[k];
      else if (k === "html") node.innerHTML = attrs[k];
      else node.setAttribute(k, attrs[k]);
    });
    (children || []).forEach(function (c) { node.appendChild(c); });
    return node;
  }

  function eye() {
    return el("div", { class: "mc-eye-wrap" }, [el("div", { class: "mc-eye" })]);
  }

  function init() {
    // ----- DOM DO BALÃO PROATIVO -----
    var bubbleText = el("span", { id: "mc-bubble-text", text: cfg.greeting });
    var bubble = el("div", {
      id: "mc-bubble",
      class: "mc-hidden",
      role: "button",
      title: "Abrir chat com a Luna"
    }, [bubbleText]);

    // ----- DOM DO CHAT -----
    var messages = el("div", { id: "mc-messages", role: "log", "aria-live": "polite" });

    // Chips de sugestões iniciais com ícones
    var suggestions = el("div", { id: "mc-quick-suggestions" });
    cfg.quickChips.forEach(function (item) {
      var text = typeof item === "string" ? item : item.text;
      var icon = typeof item === "string" ? "" : item.icon;
      var chip = el("span", { class: "mc-chip" });
      if (icon) chip.appendChild(el("i", { class: "ph " + icon, "aria-hidden": "true" }));
      chip.appendChild(el("span", { text: text }));
      chip.addEventListener("click", function () {
        submitUserMessage(text);
      });
      suggestions.appendChild(chip);
    });

    var input = el("input", {
      id: "mc-input", type: "text", placeholder: cfg.placeholder,
      autocomplete: "off", maxlength: "1000", "aria-label": cfg.placeholder,
    });
    var inputWrap = el("div", { id: "mc-input-wrap" }, [input]);

    // Ícone SVG de envio
    var sendSvg = '<svg viewBox="0 0 24 24"><path d="M2.01 21L23 12 2.01 3 2 10l15 2-15 2z"/></svg>';
    var send = el("button", { id: "mc-send", type: "submit", "aria-label": "Enviar mensagem", html: sendSvg });
    var form = el("form", { id: "mc-form" }, [inputWrap, send]);

    var title = el("span", { id: "mc-title", text: cfg.title });
    var statusBar = el("span", { id: "mc-status-bar", text: "online" });
    var headerTitles = el("div", { class: "mc-header-titles" }, [title, statusBar]);

    var headerAvatar = el("div", { class: "mc-header-avatar" }, [
      el("div", { class: "mc-header-avatar-inner" }, [
        el("div", { class: "h-eye" }),
        el("div", { class: "h-eye" })
      ]),
      el("div", { class: "mc-header-avatar-badge" })
    ]);
    var headerBrand = el("div", { class: "mc-header-brand" }, [headerAvatar, headerTitles]);

    var close = el("button", { id: "mc-close", type: "button", "aria-label": "Fechar chat", text: "\u00d7" });
    var header = el("div", { id: "mc-header" }, [headerBrand, close]);

    var panel = el("div", { id: "mc-panel", class: "mc-hidden", role: "dialog", "aria-label": cfg.title },
      [header, messages, form]);

    // ----- DOM DO MASCOTE -----
    var face = el("div", { class: "mc-face" }, [
      eye(), eye(),
      el("div", { class: "mc-cheek l" }), el("div", { class: "mc-cheek r" }),
    ]);
    var body = el("div", { class: "mc-body" }, [face]);
    var avatar = el("button", {
      id: "mc-avatar", type: "button", class: "mc-enter",
      title: "Conversar com a " + cfg.title, "aria-label": "Abrir chat com a " + cfg.title,
    }, [body]);
    var zzz = el("div", { id: "mc-zzz", text: "Z z z" });
    var stage = el("div", { id: "mc-stage" }, [avatar, zzz]);

    var widget = el("div", { id: "mc-widget" }, [bubble, panel, stage]);
    document.body.appendChild(widget);

    var eyeWraps = widget.querySelectorAll(".mc-eye-wrap");

    // ----- ANIMAÇÕES UTILITÁRIAS -----
    var ANIM_CLASSES = ["mc-enter", "mc-jump", "mc-wave", "mc-startle", "mc-jelly", "mc-spin", "mc-bow", "mc-nod", "mc-byebye", "mc-pop", "mc-wake", "mc-droop"];
    function play(cls, ms) {
      if (reduceMotion) return;
      avatar.classList.remove.apply(avatar.classList, ANIM_CLASSES);
      void avatar.offsetWidth;
      avatar.classList.add(cls);
      setTimeout(function () { avatar.classList.remove(cls); }, ms || 800);
    }

    // ----- HUMOR -----
    // Estado de ânimo do mascote. O humor volta ao neutro sozinho (e a cada nova
    // pergunta, em submitUserMessage), para ela não ficar presa numa cara só.
    var MOOD_CLASSES = ["mc-happy", "mc-sad", "mc-think"];
    var moodTimer = null;
    function mood(name, ms) {
      if (moodTimer) { clearTimeout(moodTimer); moodTimer = null; }
      avatar.classList.remove.apply(avatar.classList, MOOD_CLASSES);
      if (!name) return;
      void avatar.offsetWidth;
      avatar.classList.add(name);
      if (ms) {
        moodTimer = setTimeout(function () {
          avatar.classList.remove(name);
          moodTimer = null;
          statusBar.textContent = "online";   // o humor passa, a barra volta ao normal
        }, ms);
      }
    }

    // Textos de espera: variar dá a sensação de alguém pensando, não de um spinner.
    var THINK_TEXTS = ["pensando...", "procurando...", "só um instante...", "dando uma olhada...", "um segundinho..."];
    var thinkIdx = 0;

    // Lágrima: reservada para falha de verdade (não para "não encontrei").
    function tear(delayMs) {
      if (reduceMotion) return;
      setTimeout(function () {
        var t = el("span", { class: "mc-tear" });
        face.appendChild(t);
        setTimeout(function () { t.remove(); }, 1900);
      }, delayMs || 0);
    }

    // Reação de "não deu certo": ela fica triste, o corpo murcha e o status conta.
    function sadReaction(comLagrima, status) {
      var jaTriste = avatar.classList.contains("mc-sad");
      mood("mc-sad", 9000);
      statusBar.textContent = status || "que pena...";
      if (!jaTriste) {
        play("mc-droop", 900);
        if (comLagrima) tear(260);
      }
    }

    // Humor da resposta: ela "lê" o que devolveu. Recusa/pedido bloqueado/nada
    // encontrado deixa a Luna sem graça; o resto é alegria — e a comemoração muda
    // de tamanho conforme a resposta (lista longa ganha aceno, não pulinho).
    var SEM_RESPOSTA = /(n[ãa]o (encontrei|tenho|achei|consegui|posso (fornecer|responder|ajudar|informar|atender))|n[ãa]o sei|s[óo] (posso|consigo) (ajudar|responder)|ajudo (apenas|somente)|treinada (apenas|somente)|fora do (meu|nosso) escopo)/i;
    var RECUSA = /(s[óo] (posso|consigo) (ajudar|responder)|ajudo (apenas|somente)|treinada (apenas|somente)|fora do (meu|nosso) escopo|assuntos (do|relacionados ao) CFN)/i;
    function reagirAoTexto(resposta, bloqueado) {
      if (bloqueado || SEM_RESPOSTA.test(resposta)) {
        var recusa = bloqueado || RECUSA.test(resposta);
        sadReaction(false, recusa ? "isso não é assunto do CFN" : "não encontrei...");
        track(bloqueado ? "luna-bloqueado" : "luna-sem-resposta", {}, bloqueado ? "luna_blocked" : "luna_no_answer");
        return;
      }
      mood("mc-happy", 1600);
      statusBar.textContent = "online";
      var listaLonga = resposta.length > 220;
      play(listaLonga ? "mc-nod" : "mc-jump", listaLonga ? 600 : 550);
      if (listaLonga) burst(["\u2728"], 2);
      else burst(["\u2728", "\uD83D\uDC9A"], 5);
    }

    function burst(symbols, n) {
      if (reduceMotion) return;
      for (var i = 0; i < n; i++) {
        var p = el("span", { class: "mc-particle", text: symbols[i % symbols.length] });
        var ang = (Math.PI * 2 * i) / n + Math.random() * 0.6;
        var dist = 36 + Math.random() * 26;
        p.style.setProperty("--dx", Math.cos(ang) * dist + "px");
        p.style.setProperty("--dy", Math.sin(ang) * dist - 14 + "px");
        p.style.setProperty("--rot", (Math.random() * 60 - 30) + "deg");
        stage.appendChild(p);
        setTimeout(function (node) { node.remove(); }.bind(null, p), 950);
      }
    }

    // Confetes na paleta CFN (Verde, Azul, Branco e variações)
    var CONFETTI = ["#6BBE37", "#2C4563", "#58A02C", "#1E3147", "#A8A8A8", "#FFFFFF"];
    function confetti(n) {
      if (reduceMotion) return;
      for (var i = 0; i < n; i++) {
        var c = el("span", { class: "mc-confetti" });
        var ang = -Math.PI / 2 + (Math.random() - 0.5) * Math.PI * 1.3;
        var power = 40 + Math.random() * 50;
        c.style.background = CONFETTI[i % CONFETTI.length];
        c.style.setProperty("--dx", Math.cos(ang) * power + "px");
        c.style.setProperty("--dy", Math.sin(ang) * power + "px");
        c.style.setProperty("--fall", 50 + Math.random() * 40 + "px");
        c.style.setProperty("--rot", (Math.random() * 720 - 360) + "deg");
        c.style.width = 4 + Math.random() * 4 + "px";
        c.style.height = 6 + Math.random() * 5 + "px";
        c.style.animationDuration = 0.9 + Math.random() * 0.5 + "s";
        stage.appendChild(c);
        setTimeout(function (node) { node.remove(); }.bind(null, c), 1500);
      }
    }

    // Piscadela simpática
    function wink() {
      var e = widget.querySelectorAll(".mc-eye")[1];
      if (!e || asleep) return;
      e.classList.add("mc-wink");
      setTimeout(function () { e.classList.remove("mc-wink"); }, 750);
    }

    // ----- ENTRADA ANIMADA -----
    setTimeout(function () {
      play("mc-wave", 900);
      burst(["\u2728", "\uD83C\uDF3F"], 5);
    }, 1150);
    setTimeout(function () {
      if (panel.classList.contains("mc-hidden")) showBubble(cfg.greeting, 6000);
    }, 1150 + cfg.bubbleDelayMs);

    // ----- CONTROLE DE SONO / ATIVIDADE -----
    // Regra: se o personagem dormir, ELE SÓ ACORDA AO CLICAR NELE!
    var lastInteraction = Date.now();
    var asleep = false;

    function wakeByClick() {
      if (asleep) {
        asleep = false;
        lastInteraction = Date.now();
        avatar.classList.remove("mc-sleep");
        statusBar.textContent = "online";
        play("mc-wake", 700);
        burst(["\u2728", "\uD83D\uDCA1", "\uD83C\uDF3F"], 5);
        showBubble("Acordei! Como posso te ajudar?", 4500);
      }
    }

    // ----- OLHAR AUTÔNOMO COM VIDA PRÓPRIA -----
    var rnd = function (a, b) { return a + Math.random() * (b - a); };
    var pick = function (list) { return list[Math.floor(Math.random() * list.length)]; };
    var cursor = { x: 0, y: 0, at: 0 };
    var gaze = { x: 0, y: 0 };
    var mode = "wander";
    var modeUntil = 0, nextTargetAt = 0, nextJitterAt = 0, nextBlinkAt = Date.now() + rnd(1500, 4000);
    var target = { x: 0, y: 0 };

    function applyGaze(x, y, fast) {
      var eyeMs = fast ? 70 : 150;
      var ease = fast ? "linear" : "cubic-bezier(.2,.8,.2,1)";
      eyeWraps.forEach(function (w) {
        w.style.transition = "transform " + eyeMs + "ms " + ease;
        w.style.transform = "translate(" + (x * 4).toFixed(2) + "px," + (y * 3.5).toFixed(2) + "px)";
      });
      face.style.transition = "transform " + (fast ? 120 : 320) + "ms ease-out";
      face.style.transform = "translate(" + (x * 3).toFixed(2) + "px," + (y * 2.5).toFixed(2) + "px)";
      gaze.x = x; gaze.y = y;
    }

    function blinkNow(double) {
      if (asleep || avatar.classList.contains("mc-happy") || avatar.matches(":hover")) return;
      var eyes = widget.querySelectorAll(".mc-eye");
      eyes.forEach(function (e) { e.classList.add("mc-shut"); });
      setTimeout(function () {
        eyes.forEach(function (e) { e.classList.remove("mc-shut"); });
        if (double) setTimeout(function () { blinkNow(false); }, 140);
      }, 110);
    }

    function wanderTarget() {
      var open = !panel.classList.contains("mc-hidden");
      if (avatar.classList.contains("mc-think")) {
        return { x: pick([-0.8, -0.4, 0.4, 0.8]) * rnd(.7, 1), y: rnd(-1, -.6) };
      }
      var r = Math.random();
      if (open && r < 0.45) return { x: rnd(-.9, -.3), y: rnd(-.8, -.2) };
      if (r < 0.18) return { x: rnd(-.15, .15), y: rnd(-.15, .15) };
      if (r < 0.34) return { x: rnd(-1, -.6), y: rnd(-.3, .3) };
      if (r < 0.46) return { x: rnd(.5, 1), y: rnd(-.3, .3) };
      if (r < 0.62) return { x: rnd(-.5, .5), y: rnd(-1, -.6) };
      if (r < 0.74) return { x: rnd(-.5, .5), y: rnd(.5, 1) };
      if (r < 0.88) return { x: rnd(-1, -.5), y: rnd(-1, -.5) };
      return { x: rnd(-1, 1), y: rnd(-1, 1) };
    }

    function chooseMode(now) {
      var cursorActive = now - cursor.at < 2500;
      if (cursorActive && Math.random() < 0.6) {
        mode = "follow"; modeUntil = now + rnd(2000, 5000);
      } else if (!cursorActive && cursor.at && Math.random() < 0.15) {
        mode = "peek"; modeUntil = now + rnd(700, 1300);
      } else {
        mode = "wander"; modeUntil = now + rnd(cursorActive ? 1500 : 3000, cursorActive ? 3500 : 7000);
        nextTargetAt = 0;
      }
    }

    var mouseTicking = false;
    window.addEventListener("mousemove", function (e) {
      if (asleep) return;
      lastInteraction = Date.now();
      if (!mouseTicking) {
        mouseTicking = true;
        requestAnimationFrame(function () {
          updateCursor(e.clientX, e.clientY);
          mouseTicking = false;
        });
      }
    }, { passive: true });

    // Toque em dispositivos móveis — mesma lógica do mousemove
    window.addEventListener("touchmove", function (e) {
      if (asleep) return;
      lastInteraction = Date.now();
      var t = e.touches[0];
      if (t) updateCursor(t.clientX, t.clientY);
    }, { passive: true });

    function updateCursor(cx, cy) {
      var r = avatar.getBoundingClientRect();
      var dx = cx - (r.left + r.width / 2);
      var dy = cy - (r.top + r.height / 2);
      var angle = Math.atan2(dy, dx);
      var near = Math.min(1, Math.hypot(dx, dy) / 220);
      cursor.x = Math.cos(angle) * near;
      cursor.y = Math.sin(angle) * near;
      cursor.at = Date.now();
      if (mode === "follow") applyGaze(cursor.x, cursor.y, true);
    }

    setInterval(function () {
      if (asleep || document.hidden) return;
      var now = Date.now();

      if (now >= nextBlinkAt) {
        blinkNow(Math.random() < 0.2);
        nextBlinkAt = now + rnd(2200, 6500);
      }
      if (reduceMotion) { if (mode === "follow") applyGaze(cursor.x, cursor.y, true); return; }

      if (now >= modeUntil) chooseMode(now);

      if (mode === "follow") {
        applyGaze(cursor.x, cursor.y, true);
      } else if (mode === "peek") {
        applyGaze(cursor.x, cursor.y, false);
      } else {
        if (now >= nextTargetAt) {
          target = wanderTarget();
          var dist = Math.hypot(target.x - gaze.x, target.y - gaze.y);
          applyGaze(target.x, target.y, false);
          nextTargetAt = now + rnd(900, 2600);
          nextJitterAt = now + rnd(350, 800);
          if (dist > 1.2 && Math.random() < 0.5) setTimeout(blinkNow, 90);
        } else if (now >= nextJitterAt) {
          applyGaze(target.x + rnd(-.1, .1), target.y + rnd(-.1, .1), false);
          nextJitterAt = now + rnd(300, 700);
        }
      }
    }, 110);

    // Dorme quando fica parado por tempo suficiente (e o chat estiver fechado)
    setInterval(function () {
      if (!asleep && Date.now() - lastInteraction > cfg.sleepAfterMs && panel.classList.contains("mc-hidden")) {
        asleep = true;
        avatar.classList.add("mc-sleep");
        statusBar.textContent = "dormindo...";
        bubble.classList.add("mc-hidden");
      }
    }, 2000);

    // ----- MENSAGENS PROATIVAS PERIÓDICAS (CONVITES DE AJUDA) -----
    // Caso o usuário esteja na página sem interagir, exibe mensagens amigáveis
    var proactiveNudges = [
      "Tem alguma dúvida sobre nutrição ou regulamentação?",
      "Precisa de ajuda com alguma informação do CFN?",
      "Estou por aqui caso queira tirar dúvidas!",
      "Posso te ajudar a encontrar algo no site?",
      "Quer saber mais sobre o Código de Ética ou registro?"
    ];
    var nudgeIdx = 0;
    var bubbleTimeout = null;

    function showBubble(text, durationMs) {
      if (!panel.classList.contains("mc-hidden") || asleep) return;
      bubbleText.textContent = text;
      bubble.classList.remove("mc-hidden");
      if (bubbleTimeout) clearTimeout(bubbleTimeout);
      bubbleTimeout = setTimeout(function () {
        bubble.classList.add("mc-hidden");
      }, durationMs || 6000);
    }

    // Clique no balão abre o chat
    bubble.addEventListener("click", function () {
      openPanel();
    });

    setInterval(function () {
      // Dispara se acordado, chat fechado e usuário sem abrir chat recentemente
      if (!asleep && panel.classList.contains("mc-hidden") && !document.hidden) {
        var msg = proactiveNudges[nudgeIdx % proactiveNudges.length];
        nudgeIdx++;
        showBubble(msg, 6500);
        play("mc-wave", 750);
      }
    }, cfg.nudgeIntervalMs);

    // ----- GERENCIAMENTO DO CHAT E MENSAGENS -----
    function escapeHtml(s) {
      return String(s)
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;");
    }

    // O modelo às vezes devolve Markdown (**negrito**, ## título, <url>, "- item").
    // O balão é texto puro: tira os marcadores no que ela digita (textoPlano) e
    // aplica negrito/lista de verdade só na versão final (linkify). No fim,
    // garante a inicial maiúscula no começo da mensagem e em cada item de lista.
    function limparMarkdown(s, comoHtml) {
      s = String(s).replace(/<((?:https?:\/\/|www\.)[^>\s]+)>/g, "$1");   // <https://x> -> https://x
      s = s.replace(/^[ \t]*#{1,6}[ \t]*/gm, "").replace(/^[ \t]*[-*][ \t]+/gm, "• ");
      if (comoHtml) {
        s = escapeHtml(s)
          .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
          .replace(/__(.+?)__/g, "<strong>$1</strong>")
          .replace(/`([^`]+)`/g, "<code>$1</code>");
      } else {
        s = s.replace(/\*\*(.+?)\*\*/g, "$1").replace(/__(.+?)__/g, "$1").replace(/`([^`]+)`/g, "$1");
      }
      // Maiúscula na primeira letra visível — no início e em cada item de lista —
      // sem mexer em URL, domínio solto, e-mail ou número. O "(?:<[^>]+>\s*)*"
      // pula tag eventual (o <strong> do negrito) para chegar na letra.
      var TAG = "(?:<[^>]+>\\s*)*";
      function ehUrl(visivel) {
        if (/^(https?:\/\/|ftp:\/\/|www\.)/i.test(visivel)) return true;
        var primeiro = visivel.split(/\s+/)[0] || "";
        if (/^[\w.+-]+@[\w-]+\.[\w.-]+/.test(primeiro)) return true;
        return /^[\w-]+(\.[\w-]+)+/.test(primeiro);
      }
      function capitalizar(texto, re) {
        return texto.replace(re, function (m, antes, c, offset) {
          return ehUrl(texto.slice(offset + antes.length)) ? m : antes + c.toUpperCase();
        });
      }
      return capitalizar(
        capitalizar(s, new RegExp("^(\\s*" + TAG + ")([a-zà-öø-ÿ])")),
        new RegExp("^(•\\s*" + TAG + ")([a-zà-öø-ÿ])", "gm")
      );
    }
    function textoPlano(s) { return limparMarkdown(s, false); }

    // Transforma URLs em links clicáveis — mostra sem protocolo e sem / final
    function linkify(node, text) {
      var safe = limparMarkdown(text, true);

      function wrap(url) {
        var limpo = url.replace(/[.,;:!?)\]]+$/, "");
        var resto = url.slice(limpo.length);
        var href = /^https?:\/\//i.test(limpo) ? limpo : "https://" + limpo;
        var amostra = limpo.replace(/^https?:\/\//, "").replace(/\/$/, "");
        return '<a href="' + href + '" target="_blank" rel="noopener">' + amostra + "</a>" + resto;
      }

      // URLs com protocolo + domínios nus (ex: suporte.cfn.org.br)
      var html = safe.replace(/(https?:\/\/[^\s<]+|(?=[^\s<]*[a-zA-Z])[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+){2,}(?:\/[^\s<]*)?)/g, wrap);
      node.innerHTML = html;
    }

    function addMessage(text, who) {
      var row = el("div", { class: "mc-msg-row mc-" + who + "-row" });
      var m = el("div", { class: "mc-msg mc-" + who });
      linkify(m, text);
      row.appendChild(m);

      messages.appendChild(row);
      messages.scrollTop = messages.scrollHeight;
      return m;
    }

    function typewriter(node, text) {
      // Digita sem os marcadores de Markdown; a formatação entra no fim (linkify).
      var plain = textoPlano(text);
      if (reduceMotion || text.length > 700) { node.textContent = plain; return Promise.resolve(); }
      return new Promise(function (resolve) {
        var i = 0;
        (function tick() {
          i = Math.min(plain.length, i + 2);
          node.textContent = plain.slice(0, i);
          messages.scrollTop = messages.scrollHeight;
          if (i < plain.length) setTimeout(tick, 14); else resolve();
        })();
      });
    }

    // Repertório variado de reações ao ABRIR o chat (cada clique uma surpresa diferente!)
    var OPEN_REACTIONS = [
      {
        anim: "mc-spin", duration: 650,
        effect: function () { confetti(14); wink(); }
      },
      {
        anim: "mc-jump", duration: 550,
        effect: function () { burst(["\uD83D\uDC9A", "\u2728", "\uD83C\uDF3F"], 5); }
      },
      {
        anim: "mc-jelly", duration: 850,
        effect: function () { confetti(10); wink(); }
      },
      {
        anim: "mc-pop", duration: 500,
        effect: function () { burst(["\u2728", "\u2728", "\uD83D\uDCA1"], 4); }
      },
      {
        anim: "mc-wave", duration: 800,
        effect: function () { burst(["\uD83D\uDC4B", "\u2728"], 3); }
      }
    ];

    // Repertório variado de reações ao FECHAR o chat (despedidas gentis e expressivas!)
    var CLOSE_REACTIONS = [
      {
        anim: "mc-byebye", duration: 800,
        bubble: "Até logo! Estarei aqui se precisar. \uD83D\uDC4B"
      },
      {
        anim: "mc-bow", duration: 750,
        bubble: "Obrigada pela conversa! Tenha um ótimo dia! \uD83C\uDF3F"
      },
      {
        anim: "mc-nod", duration: 600,
        bubble: "Qualquer dúvida, é só me chamar de novo! \u2728"
      },
      {
        anim: "mc-jelly", duration: 750,
        bubble: "Tchauzinho! Conte sempre com o CFN. \uD83D\uDE0A"
      }
    ];

    var openIdx = 0;
    var closeIdx = 0;

    function openPanel() {
      bubble.classList.add("mc-hidden");
      panel.classList.remove("mc-hidden", "mc-closing");
      track("luna-open", {}, "luna_open");
      if (window.innerWidth <= 480) document.body.classList.add("mc-chat-open");

      // Adiciona mensagem inicial e sugestões se primeira vez
      if (!messages.children.length) {
        addMessage(cfg.greeting, "bot");
        messages.appendChild(suggestions);
      }

      // Escolhe reação de abertura diferente a cada interação
      var reaction = OPEN_REACTIONS[openIdx % OPEN_REACTIONS.length];
      openIdx++;
      play(reaction.anim, reaction.duration);
      if (reaction.effect) reaction.effect();

      input.focus();
    }

    function closePanel() {
      if (panel.classList.contains("mc-hidden") || panel.classList.contains("mc-closing")) return;
      track("luna-close", {}, "luna_close");
      document.body.classList.remove("mc-chat-open");

      // Escolhe reação de despedida diferente a cada fechamento
      var reaction = CLOSE_REACTIONS[closeIdx % CLOSE_REACTIONS.length];
      closeIdx++;
      play(reaction.anim, reaction.duration);

      if (reduceMotion) {
        panel.classList.add("mc-hidden");
        showBubble(reaction.bubble, 4000);
        return;
      }

      panel.classList.add("mc-closing");
      setTimeout(function () {
        panel.classList.add("mc-hidden");
        panel.classList.remove("mc-closing");
        showBubble(reaction.bubble, 4500);
      }, 220);
    }

    // CLIQUE NO MASCOTE
    avatar.addEventListener("click", function () {
      lastInteraction = Date.now();
      if (asleep) {
        wakeByClick(); // SE DORMINDO: ACORDA NO CLIQUE!
      } else {
        if (panel.classList.contains("mc-hidden")) openPanel();
        else closePanel();
      }
    });

    close.addEventListener("click", closePanel);
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape") closePanel();
    });

    // Quando o input recebe foco no mobile, garante que a última mensagem fique visível
    input.addEventListener("focus", function () {
      setTimeout(function () { messages.scrollTop = messages.scrollHeight; }, 350);
    });

    // Ajusta o painel quando o teclado virtual aparece/desaparece (mobile)
    if (window.visualViewport) {
      window.visualViewport.addEventListener("resize", function () {
        if (!panel.classList.contains("mc-hidden")) {
          messages.scrollTop = messages.scrollHeight;
        }
      });
    }

    function ask() {
      var payload = {
        messages: history.slice(-6),
        pageContext: cfg.pageContext || ""
      };
      return fetch(cfg.endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      }).then(function (r) {
        return r.json().catch(function () { return {}; }).then(function (data) {
          if (!r.ok) {
            var erro = new Error(data.error || "HTTP " + r.status);
            erro.status = r.status;          // para escolher a cara e a fala certas
            erro.servidor = data.error || "";
            throw erro;
          }
          return data;                        // { reply, bloqueado, fontes, contexto }
        });
      });
    }

    function submitUserMessage(text) {
      if (!text) return;
      // Regra do serviço de IA: o texto da pergunta não vai para o GA nem para
      // log — só a contagem de caracteres.
      track("luna-msg", { caracteres: text.length }, "luna_message");
      input.value = "";
      addMessage(text, "user");
      history.push({ role: "user", content: text });

      send.disabled = true;
      mood("mc-think");                       // nova pergunta: humores anteriores saem
      statusBar.textContent = THINK_TEXTS[thinkIdx++ % THINK_TEXTS.length];

      var botMsgNode = addMessage("", "bot");
      var dots = el("span", { class: "mc-dots" }, [el("i"), el("i"), el("i")]);
      botMsgNode.appendChild(dots);

      ask().then(function (data) {
        var reply = data.reply || "(sem resposta)";
        botMsgNode.textContent = "";
        // Turno bloqueado pelo guardrail não entra no histórico: o filtro de
        // ataque do guardrail continuaria barrando as perguntas seguintes.
        if (data.bloqueado) history = [];
        else history.push({ role: "assistant", content: textoPlano(reply) });
        reagirAoTexto(reply, !!data.bloqueado);
        return typewriter(botMsgNode, reply).then(function () { linkify(botMsgNode, reply); });
      }).catch(function (err) {
        // Falha de verdade (rede, 503 do limite/chave, 429, 504): cara de triste.
        try { console.warn("[Luna]", err.status || "", err.servidor || err.message); } catch (_) {}
        track("luna-erro", { status: err.status || 0 }, "luna_error");
        if (err.status === 429) {
          mood("mc-think");                     // o limite dura ~1 min: a barra fica nesse aviso
          statusBar.textContent = "me dá 1 minuto...";
          botMsgNode.textContent = "Calma aí! Recebi muitas perguntas em sequência. Me dá 1 minuto e pergunta de novo que eu volto a responder. \uD83D\uDE05";
        } else if (err.status === 503 || err.status === 502) {
          sadReaction(true, "estou sem acesso...");
          botMsgNode.textContent = "Puxa, parece que eu fiquei sem acesso agora. Já sinalizei para quem cuida disso — tente daqui a pouco ou use a busca (Ctrl+K).";
        } else if (err.status === 504) {
          sadReaction(true, "demorei demais...");
          botMsgNode.textContent = "Demorei demais para responder essa e desisti. Pode repetir com outras palavras? 🙏";
        } else {
          sadReaction(true, "algo deu errado...");
          botMsgNode.textContent = "Opa, algo deu errado aqui do meu lado. Tente de novo em instantes!";
        }
      }).then(function () {
        send.disabled = false;
        input.focus();
      });
    }

    form.addEventListener("submit", function (e) {
      e.preventDefault();
      var text = input.value.trim();
      submitUserMessage(text);
    });
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
