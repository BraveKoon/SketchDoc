// built from shared/editor — input hash 2144289b35ff1281 (run scripts/sync-shared.sh) 
(() => {
  // shared/formats.js
  var EXPORT_FORMATS = [
    { id: "docx", label: "Word 문서", ext: "docx", mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", hint: "Word·한글·Google 문서에서 열고 고칠 수 있어요" },
    { id: "pdf", label: "PDF", ext: "pdf", mime: "application/pdf", hint: "어디서나 똑같이 보이는 파일. 보내거나 인쇄할 때" },
    { id: "md", label: "Markdown", ext: "md", mime: "text/markdown", hint: "개발·메모 앱에서 쓰는 텍스트 형식" },
    { id: "html", label: "웹 페이지", ext: "html", mime: "text/html", hint: "브라우저에서 바로 열리는 파일 하나" },
    { id: "txt", label: "텍스트", ext: "txt", mime: "text/plain", hint: "서식 없이 글자만" }
  ];

  // shared/xml.js
  var VOID = /* @__PURE__ */ new Set(["br", "img", "hr", "meta", "link", "input", "col", "area", "base", "wbr", "source", "param"]);
  var RAW_TEXT = /* @__PURE__ */ new Set(["script", "style"]);
  var BLOCKISH = /* @__PURE__ */ new Set(["p", "div", "h1", "h2", "h3", "h4", "h5", "h6", "ul", "ol", "table", "blockquote", "pre", "hr", "nav", "section", "article"]);
  var NAMED = {
    amp: "&",
    lt: "<",
    gt: ">",
    quot: '"',
    apos: "'",
    nbsp: " ",
    hellip: "…",
    ndash: "–",
    mdash: "—",
    lsquo: "‘",
    rsquo: "’",
    ldquo: "“",
    rdquo: "”",
    bull: "•",
    middot: "·",
    copy: "©",
    reg: "®",
    times: "×",
    laquo: "«",
    raquo: "»",
    trade: "™",
    deg: "°",
    para: "¶",
    sect: "§",
    larr: "←",
    rarr: "→",
    uarr: "↑",
    darr: "↓"
  };
  function decodeEntities(s) {
    if (!s.includes("&")) return s;
    return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z][a-z0-9]*);/gi, (m, e) => {
      if (e[0] === "#") {
        const code = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
        if (!Number.isFinite(code) || code <= 0 || code > 1114111 || code >= 55296 && code <= 57343) return "";
        return String.fromCodePoint(code);
      }
      const v = NAMED[e.toLowerCase()];
      return v === void 0 ? m : v;
    });
  }
  function escapeHtml(s) {
    return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  }
  function escapeAttr(s) {
    return String(s).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  }
  function parseMarkup(src, { html = false } = {}) {
    const root = { tag: "#root", attrs: {}, children: [] };
    const stack = [root];
    const n = src.length;
    let i = 0;
    const top = () => stack[stack.length - 1];
    const pushText = (t) => {
      if (!t) return;
      const cur = top().children;
      const last = cur.length - 1;
      const text = decodeEntities(t);
      if (last >= 0 && typeof cur[last] === "string") cur[last] += text;
      else cur.push(text);
    };
    const closeTo = (names, stopAt) => {
      for (let k = stack.length - 1; k > 0; k--) {
        const t = stack[k].tag;
        if (names.has(t)) {
          stack.length = k;
          return true;
        }
        if (stopAt && stopAt.has(t)) return false;
      }
      return false;
    };
    while (i < n) {
      const lt = src.indexOf("<", i);
      if (lt === -1) {
        pushText(src.slice(i));
        break;
      }
      if (lt > i) pushText(src.slice(i, lt));
      if (src.startsWith("<!--", lt)) {
        const e = src.indexOf("-->", lt + 4);
        i = e < 0 ? n : e + 3;
        continue;
      }
      if (src.startsWith("<![CDATA[", lt)) {
        const e = src.indexOf("]]>", lt + 9);
        const end = e < 0 ? n : e;
        const cur = top().children;
        const raw = src.slice(lt + 9, end);
        if (typeof cur[cur.length - 1] === "string") cur[cur.length - 1] += raw;
        else cur.push(raw);
        i = e < 0 ? n : e + 3;
        continue;
      }
      const c1 = src[lt + 1];
      if (c1 === "!" || c1 === "?") {
        const e = src.indexOf(">", lt);
        i = e < 0 ? n : e + 1;
        continue;
      }
      if (c1 === "/") {
        const e = src.indexOf(">", lt);
        const end = e < 0 ? n : e;
        let name2 = src.slice(lt + 2, end).trim();
        if (html) name2 = name2.toLowerCase();
        for (let k = stack.length - 1; k > 0; k--) if (stack[k].tag === name2) {
          stack.length = k;
          break;
        }
        i = end + 1;
        continue;
      }
      const m = /^[A-Za-z_][\w:.-]*/.exec(src.slice(lt + 1, lt + 80));
      if (!m) {
        pushText("<");
        i = lt + 1;
        continue;
      }
      let name = m[0];
      if (html) name = name.toLowerCase();
      let j = lt + 1 + m[0].length;
      const attrs = {};
      let selfClose = false;
      while (j < n) {
        while (j < n && /\s/.test(src[j])) j++;
        if (src[j] === ">") {
          j++;
          break;
        }
        if (src[j] === "/" && src[j + 1] === ">") {
          selfClose = true;
          j += 2;
          break;
        }
        if (src[j] === "/") {
          j++;
          continue;
        }
        let k = j;
        while (k < n && !/[\s=/>]/.test(src[k])) k++;
        if (k === j) {
          j++;
          continue;
        }
        let an = src.slice(j, k);
        if (html) an = an.toLowerCase();
        j = k;
        while (j < n && /\s/.test(src[j])) j++;
        let val = "";
        if (src[j] === "=") {
          j++;
          while (j < n && /\s/.test(src[j])) j++;
          const q = src[j];
          if (q === '"' || q === "'") {
            const e = src.indexOf(q, j + 1);
            const end = e < 0 ? n : e;
            val = src.slice(j + 1, end);
            j = end + 1;
          } else {
            let e = j;
            while (e < n && !/[\s>]/.test(src[e])) e++;
            val = src.slice(j, e);
            j = e;
          }
        }
        attrs[an] = decodeEntities(val);
      }
      if (html) {
        if (name === "li") closeTo(/* @__PURE__ */ new Set(["li"]), /* @__PURE__ */ new Set(["ul", "ol"]));
        else if (name === "td" || name === "th") closeTo(/* @__PURE__ */ new Set(["td", "th"]), /* @__PURE__ */ new Set(["tr", "table"]));
        else if (name === "tr") closeTo(/* @__PURE__ */ new Set(["tr"]), /* @__PURE__ */ new Set(["table"]));
        else if (BLOCKISH.has(name) && top().tag === "p") stack.length -= 1;
      }
      const el = { tag: name, attrs, children: [] };
      top().children.push(el);
      if (html && RAW_TEXT.has(name) && !selfClose) {
        const re = new RegExp(`</${name}\\s*>`, "i");
        const rest = src.slice(j);
        const mm = re.exec(rest);
        const body = mm ? rest.slice(0, mm.index) : rest;
        if (body) el.children.push(body);
        j += mm ? mm.index + mm[0].length : rest.length;
        i = j;
        continue;
      }
      if (!selfClose && !(html && VOID.has(name))) stack.push(el);
      i = j;
    }
    return root;
  }

  // shared/model.js
  var INLINE_FLAGS = ["b", "i", "u", "s", "c"];
  var BLOCK_TAGS = /* @__PURE__ */ new Set(["p", "div", "section", "article", "header", "footer", "main", "aside", "address", "figure", "figcaption", "details", "summary", "center"]);
  var SKIP_TAGS = /* @__PURE__ */ new Set(["script", "style", "head", "title", "meta", "link", "noscript", "template", "svg", "canvas", "button", "select", "textarea", "input"]);
  var styleOf = (el) => {
    const out = {};
    for (const part of (el.attrs.style || "").split(";")) {
      const k = part.indexOf(":");
      if (k > 0) out[part.slice(0, k).trim().toLowerCase()] = part.slice(k + 1).trim().toLowerCase();
    }
    return out;
  };
  function alignOf(el) {
    const a = styleOf(el)["text-align"] || (el.attrs.align || "").toLowerCase();
    if (a === "center" || a === "right" || a === "justify") return a;
    return void 0;
  }
  function applyInlineTag(el, fmt) {
    const f = { ...fmt };
    const st = styleOf(el);
    switch (el.tag) {
      case "b":
      case "strong":
        if (!/^(normal|400)$/.test(st["font-weight"] || "")) f.b = true;
        break;
      case "i":
      case "em":
      case "cite":
      case "dfn":
      case "var":
        f.i = true;
        break;
      case "u":
      case "ins":
        f.u = true;
        break;
      case "s":
      case "strike":
      case "del":
        f.s = true;
        break;
      case "code":
      case "kbd":
      case "samp":
      case "tt":
        f.c = true;
        break;
      case "a":
        if (el.attrs.href && !el.attrs.href.startsWith("#")) f.href = el.attrs.href;
        break;
      default:
        break;
    }
    const fw = st["font-weight"];
    if (fw && (fw === "bold" || fw === "bolder" || Number(fw) >= 600)) f.b = true;
    if (st["font-style"] === "italic" || st["font-style"] === "oblique") f.i = true;
    const td = st["text-decoration"] || st["text-decoration-line"] || "";
    if (td.includes("underline")) f.u = true;
    if (td.includes("line-through")) f.s = true;
    if (/monospace|consolas|courier/.test(st["font-family"] || "") && el.tag !== "a") f.c = true;
    return f;
  }
  function imgBlock(el) {
    const src = el.attrs.src || "";
    if (!src) return null;
    const st = styleOf(el);
    let width = Number(el.attrs["data-w"]);
    if (!width) {
      const m = /^(\d+(?:\.\d+)?)%$/.exec(st.width || "");
      if (m) width = Number(m[1]);
    }
    const block = { type: "img", src, alt: el.attrs.alt || "" };
    if (width > 0 && width < 100) block.width = Math.round(width);
    return block;
  }
  function addText(runs, text, fmt, pre) {
    if (!text) return;
    if (!pre) text = text.replace(/[ \t\r\n\f]+/g, " ");
    else text = text.replace(/\r\n?/g, "\n");
    if (!text) return;
    const run = { text };
    for (const k of INLINE_FLAGS) if (fmt[k]) run[k] = true;
    if (fmt.href) run.href = fmt.href;
    runs.push(run);
  }
  function inlineInto(nodes, runs, fmt, pre) {
    for (const node of nodes) {
      if (typeof node === "string") {
        addText(runs, node, fmt, pre);
        continue;
      }
      if (SKIP_TAGS.has(node.tag)) continue;
      if (node.tag === "br") {
        runs.push({ br: true });
        continue;
      }
      if (node.tag === "img") {
        const b = imgBlock(node);
        if (b) runs.push({ img: b });
        continue;
      }
      if (node.attrs && node.attrs["data-toc"] !== void 0) continue;
      inlineInto(node.children, runs, applyInlineTag(node, fmt), pre);
    }
  }
  function tidyRuns(runs) {
    const out = [];
    for (const r of runs) {
      if (r.text === "") continue;
      const prev = out[out.length - 1];
      if (prev && prev.text !== void 0 && r.text !== void 0 && INLINE_FLAGS.every((k) => !!prev[k] === !!r[k]) && prev.href === r.href) prev.text += r.text;
      else out.push({ ...r });
    }
    while (out.length && out[0].br) out.shift();
    while (out.length && out[out.length - 1].br) out.pop();
    if (out.length && out[0].text !== void 0) {
      out[0].text = out[0].text.replace(/^ +/, "");
      if (!out[0].text) out.shift();
    }
    const last = out[out.length - 1];
    if (last && last.text !== void 0) {
      last.text = last.text.replace(/ +$/, "");
      if (!last.text) out.pop();
    }
    return out;
  }
  var hasContent = (runs) => runs.some((r) => r.img || r.br || r.text !== void 0 && r.text.trim() !== "");
  function runsToBlocks(runs, make) {
    const out = [];
    let cur = [];
    const flush = () => {
      const t = tidyRuns(cur);
      if (hasContent(t)) out.push(make(t));
      cur = [];
    };
    for (const r of runs) {
      if (r.img) {
        flush();
        out.push(r.img);
      } else cur.push(r);
    }
    flush();
    return out;
  }
  function flattenToRuns(blocks) {
    const runs = [];
    const sep2 = () => {
      if (runs.length && !runs[runs.length - 1].br) runs.push({ br: true });
    };
    const walk = (list, prefix) => {
      for (const b of list) {
        if (b.type === "p" || b.type === "h" || b.type === "quote") {
          sep2();
          if (prefix) runs.push({ text: prefix });
          runs.push(...b.runs);
        } else if (b.type === "code") {
          sep2();
          runs.push({ text: b.text.replace(/\n/g, " "), c: true });
        } else if (b.type === "ul" || b.type === "ol") {
          b.items.forEach((it, idx) => {
            sep2();
            runs.push({ text: b.type === "ul" ? "• " : `${idx + 1}. ` });
            runs.push(...it.runs);
            if (it.children.length) walk(it.children, "");
          });
        }
      }
    };
    walk(blocks, "");
    return tidyRuns(runs);
  }
  function parseList(el, ctx) {
    const ordered = el.tag === "ol";
    const items = [];
    for (const child of el.children) {
      if (typeof child === "string") continue;
      if (child.tag === "li") {
        const item = { runs: [], children: [] };
        const loose = [];
        const flushLoose = () => {
          if (!loose.length) return;
          const r = tidyRuns(loose.splice(0));
          if (r.length) {
            if (item.runs.length) item.runs.push({ br: true });
            item.runs.push(...r);
          }
        };
        for (const c of child.children) {
          if (typeof c !== "string" && (c.tag === "ul" || c.tag === "ol")) {
            flushLoose();
            item.children.push(parseList(c, ctx));
          } else if (typeof c !== "string" && BLOCK_TAGS.has(c.tag)) {
            flushLoose();
            const tmp = [];
            inlineInto(c.children, tmp, {}, false);
            const r = tidyRuns(tmp.filter((x) => !x.img));
            if (r.length) {
              if (item.runs.length) item.runs.push({ br: true });
              item.runs.push(...r);
            }
          } else inlineInto([c], loose, {}, false);
        }
        flushLoose();
        item.runs = tidyRuns(item.runs);
        items.push(item);
      } else if (child.tag === "ul" || child.tag === "ol") {
        if (!items.length) items.push({ runs: [], children: [] });
        items[items.length - 1].children.push(parseList(child, ctx));
      }
    }
    return { type: ordered ? "ol" : "ul", items };
  }
  function parseTable(el, ctx) {
    const rows = [];
    const collect = (node) => {
      for (const c of node.children) {
        if (typeof c === "string") continue;
        if (c.tag === "tr") {
          const cells = [];
          for (const td of c.children) {
            if (typeof td === "string" || td.tag !== "td" && td.tag !== "th") continue;
            const blocks = blocksFrom(td.children, { ...ctx, inCell: true });
            const runs = flattenToRuns(blocks.filter((b) => b.type !== "img"));
            cells.push({ runs, header: td.tag === "th" });
            const span = Math.min(Number(td.attrs.colspan) || 1, 50);
            for (let k = 1; k < span; k++) cells.push({ runs: [], header: td.tag === "th" });
          }
          if (cells.length) rows.push(cells);
        } else if (c.tag === "thead" || c.tag === "tbody" || c.tag === "tfoot") collect(c);
      }
    };
    collect(el);
    const width = Math.max(0, ...rows.map((r) => r.length));
    for (const r of rows) while (r.length < width) r.push({ runs: [], header: false });
    return { type: "table", rows };
  }
  function blocksFrom(nodes, ctx) {
    const out = [];
    let runs = [];
    const flush = () => {
      out.push(...runsToBlocks(runs, (t) => ({ type: "p", runs: t, ...ctx.align ? { align: ctx.align } : {} })));
      runs = [];
    };
    for (const node of nodes) {
      if (typeof node === "string") {
        addText(runs, node, {}, false);
        continue;
      }
      const tag = node.tag;
      if (SKIP_TAGS.has(tag)) continue;
      if (node.attrs["data-toc"] !== void 0) {
        flush();
        out.push({ type: "toc" });
        continue;
      }
      if (/^h[1-6]$/.test(tag)) {
        flush();
        const tmp = [];
        inlineInto(node.children, tmp, {}, false);
        const level = Math.min(Number(tag[1]), 3);
        const align = alignOf(node);
        out.push(...runsToBlocks(tmp, (t) => ({ type: "h", level, runs: t, ...align ? { align } : {} })));
      } else if (tag === "ul" || tag === "ol") {
        flush();
        out.push(parseList(node, ctx));
      } else if (tag === "table") {
        flush();
        const t = parseTable(node, ctx);
        if (t.rows.length) out.push(t);
      } else if (tag === "hr") {
        flush();
        out.push({ type: "hr" });
      } else if (tag === "blockquote") {
        flush();
        const inner = blocksFrom(node.children, { ...ctx, align: void 0 });
        for (const b of inner) if (b.type === "img") out.push(b);
        const r = flattenToRuns(inner.filter((b) => b.type !== "img"));
        if (r.length) out.push({ type: "quote", runs: r });
      } else if (tag === "pre") {
        flush();
        const tmp = [];
        inlineInto(node.children, tmp, {}, true);
        const text = tmp.map((r) => r.br ? "\n" : r.text || "").join("").replace(/\n+$/, "");
        out.push({ type: "code", text });
      } else if (BLOCK_TAGS.has(tag)) {
        flush();
        const align = alignOf(node) || ctx.align;
        const inner = blocksFrom(node.children, { ...ctx, align });
        if (inner.length) out.push(...inner);
        else if (tag === "p" && !ctx.inCell) out.push({ type: "p", runs: [], ...align ? { align } : {} });
      } else if (tag === "br") {
        runs.push({ br: true });
      } else if (tag === "img") {
        const b = imgBlock(node);
        if (b) runs.push({ img: b });
      } else if (tag === "li") {
        flush();
        out.push(parseList({ tag: "ul", attrs: {}, children: [node] }, ctx));
      } else if (tag === "tr" || tag === "td" || tag === "th" || tag === "tbody" || tag === "thead") {
        flush();
        out.push(...blocksFrom(node.children, ctx));
      } else {
        inlineInto([node], runs, {}, false);
      }
    }
    flush();
    return out;
  }
  function htmlToDoc(html) {
    const root = parseMarkup(String(html || ""), { html: true });
    let nodes = root.children;
    const unwrap = (list) => {
      const els2 = list.filter((n) => typeof n !== "string");
      if (els2.length === 1 && (els2[0].tag === "html" || els2[0].tag === "body") && list.every((n) => typeof n !== "string" || !n.trim())) return unwrap(els2[0].children);
      return list;
    };
    nodes = unwrap(nodes);
    const blocks = blocksFrom(nodes, {});
    return { blocks };
  }
  function runsToHtml(runs) {
    let html = "";
    let i = 0;
    while (i < runs.length) {
      const r = runs[i];
      if (r.href && r.text !== void 0) {
        let j = i;
        let inner = "";
        while (j < runs.length && runs[j].href === r.href && runs[j].text !== void 0) {
          inner += runRaw(runs[j]);
          j++;
        }
        html += `<a href="${escapeAttr(r.href)}">${inner}</a>`;
        i = j;
      } else {
        html += runRaw(r);
        i++;
      }
    }
    return html;
  }
  function runRaw(r) {
    if (r.br) return "<br>";
    let t = escapeHtml(r.text);
    if (r.c) t = `<code>${t}</code>`;
    if (r.s) t = `<s>${t}</s>`;
    if (r.u) t = `<u>${t}</u>`;
    if (r.i) t = `<i>${t}</i>`;
    if (r.b) t = `<b>${t}</b>`;
    return t;
  }
  var alignAttr = (b) => b.align ? ` style="text-align:${b.align}"` : "";
  function headingsOf(doc) {
    const out = [];
    for (const b of doc.blocks) if (b.type === "h") out.push({ level: b.level, text: runsText(b.runs).trim(), index: out.length });
    return out;
  }
  function runsText(runs) {
    let s = "";
    for (const r of runs) s += r.br ? "\n" : r.text || "";
    return s;
  }
  function tocHtml(entries) {
    const links = entries.map((e) => `<a class="toc-${e.level}" href="#sd-h-${e.index}">${escapeHtml(e.text || "(제목 없음)")}</a>`).join("");
    return `<nav class="toc" data-toc="1" contenteditable="false"><div class="toc-title">목차</div>${links || '<div class="toc-empty">제목 스타일을 쓴 글이 아직 없어요. 제목 1·2·3 을 쓰면 여기에 나타나요.</div>'}</nav>`;
  }
  function blocksToHtml(blocks, ctx) {
    let h2 = 0;
    const heads = ctx.entries;
    const one = (b) => {
      switch (b.type) {
        case "p":
          return b.runs.length ? `<p${alignAttr(b)}>${runsToHtml(b.runs)}</p>` : `<p${alignAttr(b)}><br></p>`;
        case "h": {
          const id = `sd-h-${h2++}`;
          return `<h${b.level} id="${id}"${alignAttr(b)}>${runsToHtml(b.runs)}</h${b.level}>`;
        }
        case "quote":
          return `<blockquote>${runsToHtml(b.runs)}</blockquote>`;
        case "code":
          return `<pre>${escapeHtml(b.text)}</pre>`;
        case "hr":
          return "<hr>";
        case "toc":
          return tocHtml(heads);
        case "img":
          return `<p><img src="${escapeAttr(b.src)}" alt="${escapeAttr(b.alt || "")}"${b.width ? ` data-w="${b.width}" style="width:${b.width}%"` : ""}></p>`;
        case "ul":
        case "ol":
          return listToHtml(b);
        case "table": {
          const rows = b.rows.map((r) => `<tr>${r.map((c) => `<${c.header ? "th" : "td"}>${c.runs.length ? runsToHtml(c.runs) : "<br>"}</${c.header ? "th" : "td"}>`).join("")}</tr>`).join("");
          return `<table><tbody>${rows}</tbody></table>`;
        }
        default:
          return "";
      }
    };
    return blocks.map(one).join("");
  }
  function listToHtml(b) {
    const items = b.items.map((it) => `<li>${runsToHtml(it.runs)}${it.children.map(listToHtml).join("")}</li>`).join("");
    return `<${b.type}>${items}</${b.type}>`;
  }
  function docToHtml(doc) {
    const entries = headingsOf(doc);
    const html = blocksToHtml(doc.blocks, { entries });
    return html || "<p><br></p>";
  }
  function normalizeHtml(html) {
    return docToHtml(htmlToDoc(html));
  }
  function countableText(doc) {
    const parts = [];
    const walkList = (b) => b.items.forEach((it) => {
      parts.push(runsText(it.runs));
      it.children.forEach(walkList);
    });
    for (const b of doc.blocks) {
      if (b.type === "p" || b.type === "h" || b.type === "quote") parts.push(runsText(b.runs));
      else if (b.type === "code") parts.push(b.text);
      else if (b.type === "ul" || b.type === "ol") walkList(b);
      else if (b.type === "table") for (const r of b.rows) for (const c of r) parts.push(runsText(c.runs));
    }
    return parts.join("\n");
  }

  // shared/text.js
  function countText(text) {
    const s = String(text || "").replace(/\u200b/g, "");
    const chars = [...s.replace(/\n/g, "")].length;
    const charsNoSpace = [...s.replace(/\s/g, "")].length;
    const words = (s.match(/\S+/g) || []).length;
    const paragraphs = s.split("\n").filter((l) => l.trim() !== "").length;
    return { chars, charsNoSpace, words, paragraphs };
  }
  var WORD_CHAR = /[\p{L}\p{N}_]/u;
  function findAll(text, query, { matchCase = false, wholeWord = false } = {}) {
    if (!query) return [];
    const hay = matchCase ? text : text.toLowerCase();
    const needle = matchCase ? query : query.toLowerCase();
    const out = [];
    let from = 0;
    while (from <= hay.length - needle.length) {
      const idx = hay.indexOf(needle, from);
      if (idx < 0) break;
      const end = idx + needle.length;
      const okWord = !wholeWord || !(idx > 0 && WORD_CHAR.test(text[idx - 1])) && !(end < text.length && WORD_CHAR.test(text[end]));
      if (okWord) {
        out.push({ index: idx, length: needle.length });
        from = end;
      } else from = idx + 1;
    }
    return out;
  }
  function safeFileName(name, fallback = "문서") {
    let s = String(name || "").replace(/[\\/:*?"<>|\u0000-\u001f]/g, " ").replace(/\s+/g, " ").trim();
    s = s.replace(/^\.+/, "").replace(/[. ]+$/, "");
    if (s.length > 80) s = s.slice(0, 80).trim();
    if (/^(con|prn|aux|nul|com\d|lpt\d)$/i.test(s)) s = `${s}_`;
    return s || fallback;
  }
  var DEFAULT_TITLE = "제목 없는 문서";
  function titleFromText(text, max = 40) {
    const line = String(text || "").split("\n").map((l) => l.trim()).find((l) => l);
    if (!line) return DEFAULT_TITLE;
    return line.length > max ? `${line.slice(0, max).trim()}…` : line;
  }
  function formatKoreanDate(d = /* @__PURE__ */ new Date()) {
    return `${d.getFullYear()}년 ${d.getMonth() + 1}월 ${d.getDate()}일`;
  }
  function formatSize(n) {
    if (n < 1024 * 1024) return `${Math.max(1, Math.round(n / 1024))} KB`;
    return `${(n / 1024 / 1024).toFixed(1)} MB`;
  }
  function slugify(text, used = /* @__PURE__ */ new Map()) {
    let base = String(text).toLowerCase().trim().replace(/[^\p{L}\p{N}\s_-]/gu, "").replace(/\s/g, "-") || "section";
    const n = used.get(base) || 0;
    used.set(base, n + 1);
    return n ? `${base}-${n}` : base;
  }

  // shared/templates.js
  var TEMPLATES = [
    {
      id: "blank",
      name: "빈 문서",
      icon: "📄",
      desc: "아무것도 없는 새 문서에서 시작해요",
      html: "<p><br></p>"
    },
    {
      id: "report",
      name: "보고서",
      icon: "📊",
      desc: "요약·본문·결론이 갖춰진 업무 보고서",
      html: `<h1>[보고서 제목]</h1>
<p>작성자: [이름] · 작성일: {{date}}</p>
<nav class="toc" data-toc="1" contenteditable="false"></nav>
<h2>1. 요약</h2>
<p>[핵심 내용을 서너 문장으로 요약해 주세요.]</p>
<h2>2. 배경과 목적</h2>
<p>[이 보고서를 쓰게 된 배경과 목적을 적어 주세요.]</p>
<h2>3. 현황 분석</h2>
<table><tbody><tr><th>항목</th><th>현재</th><th>목표</th><th>비고</th></tr><tr><td>[항목 1]</td><td>[값]</td><td>[값]</td><td></td></tr><tr><td>[항목 2]</td><td>[값]</td><td>[값]</td><td></td></tr></tbody></table>
<h2>4. 결과 및 논의</h2>
<ul><li>[주요 결과 1]</li><li>[주요 결과 2]</li><li>[주요 결과 3]</li></ul>
<h2>5. 결론 및 제안</h2>
<p>[결론과 다음에 할 일을 적어 주세요.]</p>
<h3>참고 자료</h3>
<ol><li>[자료 이름 또는 링크]</li></ol>`
    },
    {
      id: "minutes",
      name: "회의록",
      icon: "📝",
      desc: "안건·결정 사항·할 일을 한눈에 정리",
      html: `<h1>[회의 이름] 회의록</h1>
<table><tbody><tr><th>일시</th><td>{{date}} [시간]</td></tr><tr><th>장소</th><td>[장소 또는 온라인 링크]</td></tr><tr><th>참석자</th><td>[이름, 이름, 이름]</td></tr><tr><th>작성자</th><td>[이름]</td></tr></tbody></table>
<h2>안건</h2>
<ol><li>[안건 1]</li><li>[안건 2]</li></ol>
<h2>논의 내용</h2>
<ul><li>[논의한 내용을 적어 주세요.]</li><li>[의견이 나뉜 부분은 입장을 함께 적어 두면 좋아요.]</li></ul>
<h2>결정 사항</h2>
<ul><li>[결정된 내용]</li></ul>
<h2>할 일</h2>
<table><tbody><tr><th>할 일</th><th>담당</th><th>기한</th></tr><tr><td>[할 일]</td><td>[이름]</td><td>[날짜]</td></tr><tr><td></td><td></td><td></td></tr></tbody></table>
<h2>다음 회의</h2>
<p>[날짜와 주제]</p>`
    },
    {
      id: "resume",
      name: "이력서",
      icon: "👤",
      desc: "경력·학력·기술을 깔끔하게 정리",
      html: `<h1>[이름]</h1>
<p>[희망 직무] · [전화번호] · [이메일] · [거주 지역]</p>
<h2>자기소개</h2>
<p>[나를 소개하는 두세 문장을 적어 주세요. 어떤 일을 해 왔고 앞으로 무엇을 하고 싶은지 담아 보세요.]</p>
<h2>경력</h2>
<h3>[회사 이름] · [직책]</h3>
<p>[2022.03 – 현재]</p>
<ul><li>[맡은 일과 성과를 숫자와 함께 적어 주세요.]</li><li>[성과 2]</li></ul>
<h3>[회사 이름] · [직책]</h3>
<p>[2019.01 – 2022.02]</p>
<ul><li>[맡은 일과 성과]</li></ul>
<h2>학력</h2>
<ul><li>[학교 이름] [전공] · [입학 – 졸업]</li></ul>
<h2>기술</h2>
<ul><li>[기술 또는 도구] — [숙련도·경험]</li><li>[기술 또는 도구]</li></ul>
<h2>자격·수상</h2>
<ul><li>[자격증·수상 이름] · [취득 연도]</li></ul>`
    },
    {
      id: "letter",
      name: "편지",
      icon: "✉️",
      desc: "안부·감사·공식 편지 어디에나",
      html: `<p style="text-align:right">{{date}}</p>
<p>[받는 분] 님께</p>
<p><br></p>
<p>안녕하세요, [보내는 사람]입니다.</p>
<p>[안부 인사를 먼저 적어 보세요. 계절이나 요즘 근황 이야기도 좋아요.]</p>
<p>[전하고 싶은 이야기를 적어 주세요. 한 문단에 한 가지 내용을 담으면 읽기 편해요.]</p>
<p>[마무리 인사와 바라는 점을 적어 주세요.]</p>
<p><br></p>
<p>감사합니다.</p>
<p style="text-align:right">[보내는 사람] 드림</p>`
    }
  ];
  function templateHtml(id, date = /* @__PURE__ */ new Date()) {
    const t = TEMPLATES.find((x) => x.id === id) || TEMPLATES[0];
    return t.html.replace(/\{\{date\}\}/g, formatKoreanDate(date));
  }

  // shared/versions.js
  var MAX_VERSIONS = 60;
  var AUTO_GAP_MS = 5 * 60 * 1e3;
  var MAX_TOTAL_CHARS = 40 * 1024 * 1024;
  var counter = 0;
  var newVersionId = (t) => `${t.toString(36)}-${(counter++).toString(36)}`;
  function charsOfHtml(html) {
    return countText(countableText(htmlToDoc(html))).chars;
  }
  function makeVersion({ html, title, kind = "auto", label = "", now = Date.now() }) {
    return { id: newVersionId(now), t: now, kind, label, title, html, chars: charsOfHtml(html) };
  }
  function shouldAutoSnapshot(list, html, now = Date.now(), gapMs = AUTO_GAP_MS) {
    const last = list[0];
    if (!last) return true;
    return last.html !== html && now - last.t >= gapMs;
  }
  function addVersion(list, version, { max = MAX_VERSIONS, maxChars = MAX_TOTAL_CHARS } = {}) {
    const last = list[0];
    let out;
    if (last && last.html === version.html) {
      if (version.kind === "auto") return list;
      out = [{ ...last, kind: version.kind, label: version.label || last.label, t: version.t }, ...list.slice(1)];
    } else out = [version, ...list];
    const size = (l) => l.reduce((s, v) => s + v.html.length, 0);
    const dropOldest = (preferAuto) => {
      for (let i = out.length - 1; i > 0; i--) if (!preferAuto || out[i].kind === "auto") {
        out = [...out.slice(0, i), ...out.slice(i + 1)];
        return true;
      }
      return false;
    };
    while (out.length > max) {
      if (!dropOldest(true) && !dropOldest(false)) break;
    }
    while (out.length > 1 && size(out) > maxChars) {
      if (!dropOldest(true) && !dropOldest(false)) break;
    }
    return out;
  }
  function kindLabel(v) {
    if (v.label) return v.label;
    return { auto: "자동 저장", manual: "직접 저장", restore: "되돌리기 직전", start: "처음 상태", import: "불러온 직후" }[v.kind] || "저장";
  }
  function changeLabel(list, index) {
    const cur = list[index];
    const prev = list[index + 1];
    if (!prev) return `${cur.chars.toLocaleString("ko-KR")}자`;
    const d = cur.chars - prev.chars;
    if (d === 0) return "서식·구조만 바뀜";
    return `${d > 0 ? "+" : "−"}${Math.abs(d).toLocaleString("ko-KR")}자`;
  }

  // shared/htmlexport.js
  var STANDALONE_CSS = `body{margin:0;background:#fff;color:#25211e;font:16px/1.75 -apple-system,BlinkMacSystemFont,"Apple SD Gothic Neo","Malgun Gothic","Noto Sans KR",system-ui,sans-serif}
article{max-width:760px;margin:0 auto;padding:48px 24px 96px}h1,h2,h3{line-height:1.35;margin:1.6em 0 .5em}h1{font-size:2em;border-bottom:1px solid #e0d8c7;padding-bottom:.25em}h2{font-size:1.5em}h3{font-size:1.2em}
p{margin:.6em 0}a{color:#1f5faa}blockquote{margin:1em 0;padding:.2em 1em;border-left:4px solid #d97757;color:#6b6259}pre{background:#f1eee6;padding:12px 14px;border-radius:8px;overflow:auto;font:14px/1.5 ui-monospace,Menlo,Consolas,monospace}
code{background:#f1eee6;padding:.1em .35em;border-radius:4px;font-family:ui-monospace,Menlo,Consolas,monospace;font-size:.92em}pre code{background:none;padding:0}
table{border-collapse:collapse;width:100%;margin:1em 0}th,td{border:1px solid #bdb4a2;padding:6px 10px;vertical-align:top;text-align:left}th{background:#efeae0}img{max-width:100%;height:auto;display:block;margin:1em auto}
hr{border:0;border-top:1px solid #c9c0ae;margin:2em 0}nav.toc{background:#f4f1ea;border-radius:10px;padding:12px 18px;margin:1.2em 0}nav.toc .toc-title{font-weight:700;margin-bottom:6px}nav.toc a{display:block;text-decoration:none;color:inherit;padding:2px 0}nav.toc .toc-2{padding-left:1.2em}nav.toc .toc-3{padding-left:2.4em}
@media print{article{padding:0}}`;
  function docToStandaloneHtml(doc, title) {
    const body = blocksToHtml(doc.blocks, { entries: headingsOf(doc) }).replace(/ contenteditable="false"/g, "").replace(/ data-toc="1"/g, "").replace(/ data-w="\d+"/g, "");
    return `<!doctype html>
<html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(title || "문서")}</title><style>${STANDALONE_CSS}</style></head><body><article>${body}</article></body></html>
`;
  }

  // shared/markdown.js
  function escMd(text) {
    return text.replace(/\u00a0/g, " ").replace(/([\\`*_[\]<>|~])/g, "\\$1");
  }
  function runsToMd(runs, { inTable = false } = {}) {
    let out = "";
    let i = 0;
    const one = (r) => {
      if (r.br) return inTable ? "<br>" : "  \n";
      let t = r.c ? r.text.replace(/\u00a0/g, " ") : escMd(r.text);
      if (inTable) t = t.replace(/\n/g, " ");
      if (r.c) {
        const fence = t.includes("`") ? "``" : "`";
        t = `${fence}${t}${fence}`;
      } else {
        if (!t.trim()) return t;
        const lead = /^\s*/.exec(t)[0];
        const trail = /\s*$/.exec(t)[0];
        let core = t.slice(lead.length, t.length - trail.length);
        if (core) {
          if (r.s) core = `~~${core}~~`;
          if (r.b && r.i) core = `***${core}***`;
          else if (r.b) core = `**${core}**`;
          else if (r.i) core = `*${core}*`;
          if (r.u) core = `<u>${core}</u>`;
        }
        t = lead + core + trail;
      }
      return t;
    };
    while (i < runs.length) {
      const r = runs[i];
      if (r.href && r.text !== void 0) {
        let j = i;
        let inner = "";
        while (j < runs.length && runs[j].href === r.href && runs[j].text !== void 0) {
          inner += one({ ...runs[j], href: void 0 });
          j++;
        }
        out += `[${inner}](${r.href.replace(/\)/g, "%29").replace(/ /g, "%20")})`;
        i = j;
      } else {
        out += one(r);
        i++;
      }
    }
    return out;
  }
  function listToMd(b, depth, lines) {
    b.items.forEach((it, idx) => {
      const marker = b.type === "ul" ? "-" : `${idx + 1}.`;
      const pad = " ".repeat(depth * 3);
      const body = runsToMd(it.runs).split("\n");
      lines.push(`${pad}${marker} ${body[0]}`);
      for (const extra of body.slice(1)) lines.push(`${pad}${" ".repeat(marker.length + 1)}${extra}`);
      for (const c of it.children) listToMd(c, depth + 1, lines);
    });
  }
  function docToMarkdown(doc) {
    const out = [];
    const refs = [];
    const entries = headingsOf(doc);
    for (const b of doc.blocks) {
      switch (b.type) {
        case "p":
          out.push(b.runs.length ? runsToMd(b.runs) : "");
          break;
        case "h": {
          out.push(`${"#".repeat(b.level)} ${runsToMd(b.runs).replace(/\n/g, " ")}`);
          break;
        }
        case "quote":
          out.push(runsToMd(b.runs).split("\n").map((l) => `> ${l}`).join("\n"));
          break;
        case "code":
          out.push(`\`\`\`
${b.text}
\`\`\``);
          break;
        case "hr":
          out.push("---");
          break;
        case "ul":
        case "ol": {
          const lines = [];
          listToMd(b, 0, lines);
          out.push(lines.join("\n"));
          break;
        }
        case "table": {
          const cols = b.rows[0].length;
          const row = (r) => `| ${r.map((c) => runsToMd(c.runs, { inTable: true })).join(" | ")} |`;
          const lines = [row(b.rows[0]), `| ${Array(cols).fill("---").join(" | ")} |`, ...b.rows.slice(1).map(row)];
          out.push(lines.join("\n"));
          break;
        }
        case "img": {
          if (/^data:/i.test(b.src)) {
            refs.push(`[image-${refs.length + 1}]: ${b.src}`);
            out.push(`![${escMd(b.alt || `사진 ${refs.length}`)}][image-${refs.length}]`);
          } else out.push(`![${escMd(b.alt || "")}](${b.src})`);
          break;
        }
        case "toc": {
          const used = /* @__PURE__ */ new Map();
          const lines = ["**목차**", ""];
          for (const e of entries) lines.push(`${"   ".repeat(e.level - 1)}- [${escMd(e.text)}](#${slugify(e.text, used)})`);
          out.push(lines.join("\n"));
          break;
        }
        default:
          break;
      }
    }
    let text = out.join("\n\n").replace(/\n{3,}/g, "\n\n");
    if (refs.length) text += `

${refs.join("\n")}`;
    return `${text.trimEnd()}
`;
  }
  function parseInline(src, fmt, refs, out, imgSink) {
    let buf = "";
    const flush = () => {
      if (buf) {
        out.push({ text: buf, ...fmt });
        buf = "";
      }
    };
    let i = 0;
    while (i < src.length) {
      const ch = src[i];
      if (ch === "\\" && i + 1 < src.length && /[\\`*_{}[\]()#+\-.!|~<>]/.test(src[i + 1])) {
        buf += src[i + 1];
        i += 2;
        continue;
      }
      if (ch === "`") {
        const m = /^(`+)([\s\S]*?[^`])\1(?!`)/.exec(src.slice(i));
        if (m) {
          flush();
          out.push({ text: m[2].replace(/^ (.*) $/, "$1"), ...fmt, c: true });
          i += m[0].length;
          continue;
        }
      }
      if (ch === "!" && src[i + 1] === "[") {
        const m = /^!\[([^\]]*)\](?:\(([^)\s]+)(?:\s+"[^"]*")?\)|\[([^\]]*)\])/.exec(src.slice(i));
        if (m) {
          const target = m[2] !== void 0 ? m[2] : refs.get((m[3] || m[1]).toLowerCase());
          if (target) {
            flush();
            imgSink.push({ type: "img", src: target, alt: m[1] });
            out.push({ imgMarker: imgSink.length - 1 });
            i += m[0].length;
            continue;
          }
        }
      }
      if (ch === "[") {
        const close = findClosingBracket(src, i);
        if (close > 0) {
          const after = src.slice(close + 1);
          let m = /^\(\s*<?([^)\s>]*)>?(?:\s+"[^"]*")?\s*\)/.exec(after);
          let href;
          let used = 0;
          if (m) {
            href = m[1];
            used = m[0].length;
          } else if (m = /^\[([^\]]*)\]/.exec(after)) {
            href = refs.get((m[1] || src.slice(i + 1, close)).toLowerCase());
            used = m[0].length;
          }
          if (href !== void 0) {
            flush();
            const inner = [];
            parseInline(src.slice(i + 1, close), fmt, refs, inner, imgSink);
            for (const r of inner) out.push(r.text !== void 0 && href ? { ...r, href: decodeURI(safeDecode(href)) } : r);
            i = close + 1 + used;
            continue;
          }
        }
      }
      if (ch === "<") {
        let m = /^<(https?:\/\/[^>\s]+)>/.exec(src.slice(i));
        if (m) {
          flush();
          out.push({ text: m[1], ...fmt, href: m[1] });
          i += m[0].length;
          continue;
        }
        m = /^<(u|ins)>([\s\S]*?)<\/\1>/i.exec(src.slice(i));
        if (m) {
          flush();
          parseInline(m[2], { ...fmt, u: true }, refs, out, imgSink);
          i += m[0].length;
          continue;
        }
        m = /^<br\s*\/?>/i.exec(src.slice(i));
        if (m) {
          flush();
          out.push({ br: true });
          i += m[0].length;
          continue;
        }
        m = /^<\/?(?:b|strong|i|em|s|del|strike|span|font|mark|sub|sup|small|abbr|kbd|code|p|div|center)\b[^>]*>/i.exec(src.slice(i));
        if (m) {
          const tag = /^<\/?(\w+)/.exec(m[0])[1].toLowerCase();
          if (m[0][1] !== "/" && /^(b|strong|i|em|s|del|strike)$/.test(tag)) {
            const end = src.toLowerCase().indexOf(`</${tag}>`, i + m[0].length);
            if (end > 0) {
              flush();
              const flag = tag === "b" || tag === "strong" ? { b: true } : tag === "i" || tag === "em" ? { i: true } : { s: true };
              parseInline(src.slice(i + m[0].length, end), { ...fmt, ...flag }, refs, out, imgSink);
              i = end + tag.length + 3;
              continue;
            }
          }
          i += m[0].length;
          continue;
        }
      }
      if (ch === "*" || ch === "_" || ch === "~") {
        const run = /^(\*{1,3}|_{1,3}|~~)/.exec(src.slice(i))[0];
        const len = run.length;
        const prev = src[i - 1];
        const canOpen = src[i + len] !== void 0 && !/\s/.test(src[i + len]) && (ch !== "_" || !prev || !/[\p{L}\p{N}]/u.test(prev));
        if (canOpen && !(ch === "~" && len !== 2)) {
          let end = -1;
          let from = i + len;
          while (from < src.length) {
            const k = src.indexOf(run, from);
            if (k < 0) break;
            const before = src[k - 1];
            const after = src[k + len];
            if (before && !/\s/.test(before) && before !== "\\" && (ch !== "_" || !after || !/[\p{L}\p{N}]/u.test(after)) && src[k + len] !== ch) {
              end = k;
              break;
            }
            from = k + 1;
          }
          if (end > 0) {
            flush();
            const flag = ch === "~" ? { s: true } : len === 3 ? { b: true, i: true } : len === 2 ? { b: true } : { i: true };
            parseInline(src.slice(i + len, end), { ...fmt, ...flag }, refs, out, imgSink);
            i = end + len;
            continue;
          }
        }
      }
      if (ch === "\n") {
        flush();
        out.push({ br: true });
        i++;
        continue;
      }
      buf += ch;
      i++;
    }
    flush();
  }
  function safeDecode(s) {
    try {
      return decodeURI(s);
    } catch {
      return s;
    }
  }
  function findClosingBracket(s, start) {
    let depth = 0;
    for (let i = start; i < s.length; i++) {
      if (s[i] === "\\") {
        i++;
        continue;
      }
      if (s[i] === "[") depth++;
      else if (s[i] === "]") {
        depth--;
        if (depth === 0) return i;
      }
    }
    return -1;
  }
  function inlineRuns(text, refs) {
    const out = [];
    const imgs = [];
    const norm = text.replace(/( {2,}|\\)\n/g, "").replace(/\n/g, " ").replace(/\u0001/g, "\n");
    parseInline(norm.trim(), {}, refs, out, imgs);
    return { runs: mergeRuns(out), imgs };
  }
  function mergeRuns(runs) {
    const res = [];
    for (const r of runs) {
      if (r.imgMarker !== void 0) {
        res.push(r);
        continue;
      }
      const p = res[res.length - 1];
      if (p && p.text !== void 0 && r.text !== void 0 && ["b", "i", "u", "s", "c"].every((k) => !!p[k] === !!r[k]) && p.href === r.href) p.text += r.text;
      else res.push({ ...r });
    }
    return res;
  }
  function emit(blocks, text, refs, make) {
    const { runs, imgs } = inlineRuns(text, refs);
    let cur = [];
    const flush = () => {
      while (cur.length && cur[cur.length - 1].br) cur.pop();
      if (cur.length) blocks.push(make(cur));
      cur = [];
    };
    for (const r of runs) {
      if (r.imgMarker !== void 0) {
        flush();
        blocks.push(imgs[r.imgMarker]);
      } else cur.push(r);
    }
    flush();
  }
  var isTableSep = (l) => /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(l) && l.includes("-");
  var splitRow = (l) => {
    let s = l.trim();
    if (s.startsWith("|")) s = s.slice(1);
    if (s.endsWith("|") && !s.endsWith("\\|")) s = s.slice(0, -1);
    const cells = [];
    let cur = "";
    for (let i = 0; i < s.length; i++) {
      if (s[i] === "\\" && s[i + 1] === "|") {
        cur += "|";
        i++;
      } else if (s[i] === "|") {
        cells.push(cur.trim());
        cur = "";
      } else cur += s[i];
    }
    cells.push(cur.trim());
    return cells;
  };
  var LIST_RE = /^(\s*)([-*+]|\d{1,9}[.)])\s+(.*)$/;
  function parseBlocks(lines, refs) {
    const blocks = [];
    let i = 0;
    const para = [];
    const flushPara = () => {
      if (!para.length) return;
      emit(blocks, para.join("\n"), refs, (runs) => ({ type: "p", runs }));
      para.length = 0;
    };
    while (i < lines.length) {
      const line = lines[i];
      if (/^\s*$/.test(line)) {
        flushPara();
        i++;
        continue;
      }
      const fence = /^(\s*)(```+|~~~+)\s*[\w-]*\s*$/.exec(line);
      if (fence) {
        flushPara();
        const code = [];
        i++;
        while (i < lines.length && !new RegExp(`^\\s*${fence[2][0]}{${fence[2].length},}\\s*$`).test(lines[i])) {
          code.push(lines[i].replace(new RegExp(`^ {0,${fence[1].length}}`), ""));
          i++;
        }
        i++;
        blocks.push({ type: "code", text: code.join("\n") });
        continue;
      }
      const atx = /^\s{0,3}(#{1,6})\s+(.*?)\s*#*\s*$/.exec(line);
      if (atx) {
        flushPara();
        emit(blocks, atx[2], refs, (runs) => ({ type: "h", level: Math.min(atx[1].length, 3), runs }));
        i++;
        continue;
      }
      if (/^\s{0,3}([-*_])(\s*\1){2,}\s*$/.test(line) && !para.length) {
        blocks.push({ type: "hr" });
        i++;
        continue;
      }
      if (para.length && /^\s{0,3}(=+|-+)\s*$/.test(line) && !LIST_RE.test(line)) {
        const level = line.trim()[0] === "=" ? 1 : 2;
        const t = para.join("\n");
        para.length = 0;
        emit(blocks, t, refs, (runs) => ({ type: "h", level, runs }));
        i++;
        continue;
      }
      if (/^\s{0,3}>/.test(line)) {
        flushPara();
        const q = [];
        while (i < lines.length && /^\s{0,3}>/.test(lines[i])) {
          q.push(lines[i].replace(/^\s{0,3}>\s?/, ""));
          i++;
        }
        const inner = parseBlocks(q, refs);
        const runs = [];
        for (const b of inner) {
          if (b.type === "img") {
            blocks.push(b);
            continue;
          }
          const r = b.runs || (b.type === "code" ? [{ text: b.text, c: true }] : []);
          if (r.length) {
            if (runs.length) runs.push({ br: true });
            runs.push(...r);
          }
        }
        if (runs.length) blocks.push({ type: "quote", runs });
        continue;
      }
      if (line.includes("|") && i + 1 < lines.length && isTableSep(lines[i + 1]) && splitRow(line).length === splitRow(lines[i + 1]).length) {
        flushPara();
        const head = splitRow(line);
        const rows = [head.map((c) => ({ runs: inlineRuns(c, refs).runs.filter((r) => r.imgMarker === void 0), header: true }))];
        i += 2;
        while (i < lines.length && lines[i].includes("|") && !/^\s*$/.test(lines[i])) {
          const cells = splitRow(lines[i]);
          while (cells.length < head.length) cells.push("");
          rows.push(cells.slice(0, head.length).map((c) => ({ runs: inlineRuns(c, refs).runs.filter((r) => r.imgMarker === void 0), header: false })));
          i++;
        }
        blocks.push({ type: "table", rows });
        continue;
      }
      const li = LIST_RE.exec(line);
      if (li && !(para.length && !/^\d/.test(li[2]) === false && false)) {
        flushPara();
        const [list, next] = parseList2(lines, i, refs);
        blocks.push(list);
        i = next;
        continue;
      }
      if (/^\[[^\]]+\]:\s*\S+/.test(line)) {
        i++;
        continue;
      }
      if (/^\s*<(?!\/?(?:b|strong|i|em|u|s|del|a|span|code|br)\b)[^>]+>\s*$/i.test(line)) {
        i++;
        continue;
      }
      para.push(line.replace(/^\s{0,3}/, ""));
      i++;
    }
    flushPara();
    return blocks;
  }
  function parseList2(lines, start, refs) {
    const first = LIST_RE.exec(lines[start]);
    const baseIndent = first[1].replace(/\t/g, "    ").length;
    const ordered = /\d/.test(first[2]);
    const list = { type: ordered ? "ol" : "ul", items: [] };
    let i = start;
    while (i < lines.length) {
      const m = LIST_RE.exec(lines[i]);
      if (!m) break;
      const indent = m[1].replace(/\t/g, "    ").length;
      if (indent < baseIndent) break;
      if (indent >= baseIndent + 2 && list.items.length) {
        const [sub, next] = parseList2(lines, i, refs);
        list.items[list.items.length - 1].children.push(sub);
        i = next;
        continue;
      }
      if (/\d/.test(m[2]) !== ordered) break;
      let text = m[3].replace(/^\[( |x|X)\]\s+/, (mm, c) => c === " " ? "☐ " : "☑ ");
      i++;
      while (i < lines.length && lines[i].trim() !== "" && !LIST_RE.test(lines[i]) && /^\s+/.test(lines[i])) {
        text += `
${lines[i].trim()}`;
        i++;
      }
      const { runs } = inlineRuns(text, refs);
      list.items.push({ runs: runs.filter((r) => r.imgMarker === void 0), children: [] });
      let j = i;
      while (j < lines.length && lines[j].trim() === "") j++;
      if (j > i && j < lines.length && LIST_RE.test(lines[j]) && LIST_RE.exec(lines[j])[1].replace(/\t/g, "    ").length >= baseIndent) i = j;
    }
    return [list, i];
  }
  function markdownToDoc(md) {
    const text = String(md || "").replace(/^\ufeff/, "").replace(/\r\n?/g, "\n");
    const refs = /* @__PURE__ */ new Map();
    const lines = [];
    let inFence = false;
    for (const l of text.split("\n")) {
      if (/^\s*(```|~~~)/.test(l)) inFence = !inFence;
      const m = !inFence && /^\s{0,3}\[([^\]]+)\]:\s*(\S+)(?:\s+"[^"]*")?\s*$/.exec(l);
      if (m) refs.set(m[1].toLowerCase(), m[2].replace(/^<|>$/g, ""));
      else lines.push(l.replace(/\t/g, "    "));
    }
    if (lines[0] === "---") {
      const end = lines.indexOf("---", 1);
      if (end > 0) lines.splice(0, end + 1);
    }
    const blocks = parseBlocks(lines, refs);
    return { blocks };
  }
  function textToDoc(text) {
    const lines = String(text || "").replace(/^\ufeff/, "").replace(/\r\n?/g, "\n").replace(/\t/g, "    ").split("\n");
    const blocks = [];
    let blank = 0;
    for (const l of lines) {
      if (l.trim() === "") {
        blank++;
        continue;
      }
      if (blank > 0 && blocks.length) blocks.push({ type: "p", runs: [] });
      blank = 0;
      blocks.push({ type: "p", runs: [{ text: l.replace(/\s+$/, "") }] });
    }
    return { blocks };
  }
  function docToText(doc) {
    const lines = [];
    const list = (b, depth) => b.items.forEach((it, idx) => {
      lines.push(`${"    ".repeat(depth)}${b.type === "ul" ? "-" : `${idx + 1}.`} ${runsText(it.runs).replace(/\n/g, " ")}`);
      it.children.forEach((c) => list(c, depth + 1));
    });
    for (const b of doc.blocks) {
      if (b.type === "p" || b.type === "h" || b.type === "quote") lines.push(runsText(b.runs).replace(/\u00a0/g, " "));
      else if (b.type === "code") lines.push(b.text);
      else if (b.type === "ul" || b.type === "ol") list(b, 0);
      else if (b.type === "table") for (const r of b.rows) lines.push(r.map((c) => runsText(c.runs).replace(/\n/g, " ")).join("	"));
      else if (b.type === "hr") lines.push("----------");
      else if (b.type === "toc") {
        lines.push("목차");
        for (const e of headingsOf(doc)) lines.push(`${"  ".repeat(e.level - 1)}${e.text}`);
      }
      if (b.type !== "ul" && b.type !== "ol") lines.push("");
    }
    return `${lines.join("\n").replace(/\n{3,}/g, "\n\n").trimEnd()}
`;
  }

  // shared/store.js
  var INDEX = "index.json";
  var POSITIONS = "positions.json";
  var docPath = (id) => `docs/${id}.json`;
  var versionsPath = (id) => `docs/${id}.versions.json`;
  var validId = (id) => typeof id === "string" && /^[a-z0-9][a-z0-9-]{3,60}$/i.test(id);
  var DocStore = class {
    constructor(adapter, { now = () => Date.now(), makeId } = {}) {
      this.fs = adapter;
      this.now = now;
      this.makeId = makeId || (() => `${now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`);
      this.index = null;
      this.positions = null;
      this.queue = Promise.resolve();
    }
    /** Runs tasks one after another so the index file is never written concurrently. */
    _serial(fn) {
      const run = this.queue.then(fn, fn);
      this.queue = run.catch(() => {
      });
      return run;
    }
    async _load() {
      if (this.index) return this.index;
      let parsed = null;
      try {
        const raw = await this.fs.read(INDEX);
        if (raw) parsed = JSON.parse(raw);
      } catch {
        parsed = null;
      }
      if (parsed && parsed.docs && typeof parsed.docs === "object") {
        this.index = parsed;
        return parsed;
      }
      const docs = {};
      let names = [];
      try {
        names = await this.fs.list("docs");
      } catch {
        names = [];
      }
      for (const n of names) {
        const m = /^(.+)\.json$/.exec(n);
        if (!m || m[1].endsWith(".versions")) continue;
        try {
          const d = JSON.parse(await this.fs.read(docPath(m[1])));
          if (d && validId(d.id)) docs[d.id] = this._meta(d);
        } catch {
        }
      }
      this.index = { v: 1, docs };
      if (names.length) await this._saveIndex();
      return this.index;
    }
    _saveIndex() {
      return this.fs.write(INDEX, JSON.stringify(this.index));
    }
    _meta(d) {
      const text = countableText(htmlToDoc(d.html || ""));
      const c = countText(text);
      return { id: d.id, title: d.title || DEFAULT_TITLE, createdAt: d.createdAt, updatedAt: d.updatedAt, chars: c.chars, words: c.words, preview: text.replace(/\s+/g, " ").trim().slice(0, 90) };
    }
    async list() {
      return this._serial(async () => {
        const idx = await this._load();
        return Object.values(idx.docs).sort((a, b) => b.updatedAt - a.updatedAt);
      });
    }
    async get(id) {
      if (!validId(id)) return null;
      try {
        const raw = await this.fs.read(docPath(id));
        return raw ? JSON.parse(raw) : null;
      } catch {
        return null;
      }
    }
    async create({ title = DEFAULT_TITLE, html = "<p><br></p>" } = {}) {
      const t = this.now();
      return this.put({ id: this.makeId(), title, html, createdAt: t });
    }
    /** Creates or updates a document. Returns the saved document. */
    async put({ id, title, html, createdAt }) {
      if (!validId(id)) throw new Error("문서 번호가 올바르지 않아요.");
      return this._serial(async () => {
        const idx = await this._load();
        const t = this.now();
        const prev = idx.docs[id];
        const doc = { id, title: (title || DEFAULT_TITLE).slice(0, 200), html: String(html || ""), createdAt: prev ? prev.createdAt : createdAt || t, updatedAt: t };
        await this.fs.write(docPath(id), JSON.stringify(doc));
        idx.docs[id] = this._meta(doc);
        await this._saveIndex();
        return doc;
      });
    }
    async remove(id) {
      if (!validId(id)) return false;
      return this._serial(async () => {
        const idx = await this._load();
        await this.fs.remove(docPath(id));
        await this.fs.remove(versionsPath(id));
        delete idx.docs[id];
        await this._saveIndex();
        const pos = await this._loadPositions();
        if (pos[id]) {
          delete pos[id];
          await this.fs.write(POSITIONS, JSON.stringify(pos));
        }
        return true;
      });
    }
    async _loadPositions() {
      if (this.positions) return this.positions;
      let p = null;
      try {
        const raw = await this.fs.read(POSITIONS);
        p = raw ? JSON.parse(raw) : null;
      } catch {
        p = null;
      }
      this.positions = p && typeof p === "object" && !Array.isArray(p) ? p : {};
      return this.positions;
    }
    /** @returns {Promise<{block: number, offset: number, caret: number}|null>} */
    async getPosition(id) {
      if (!validId(id)) return null;
      return this._serial(async () => (await this._loadPositions())[id] || null);
    }
    /** Remembers the reading/typing position. Does not touch updatedAt or the order of the list. */
    async putPosition(id, { block, offset, caret }) {
      if (!validId(id)) return false;
      return this._serial(async () => {
        if (!(await this._load()).docs[id]) return false;
        const n = (v, min) => Number.isFinite(v) ? Math.max(Math.round(v), min) : min;
        const pos = await this._loadPositions();
        pos[id] = { block: n(block, 0), offset: n(offset, 0), caret: n(caret, -1) };
        await this.fs.write(POSITIONS, JSON.stringify(pos));
        return true;
      });
    }
    async getVersions(id) {
      if (!validId(id)) return [];
      try {
        const raw = await this.fs.read(versionsPath(id));
        const v = raw ? JSON.parse(raw) : [];
        return Array.isArray(v) ? v : [];
      } catch {
        return [];
      }
    }
    async putVersions(id, versions) {
      if (!validId(id)) throw new Error("문서 번호가 올바르지 않아요.");
      await this.fs.write(versionsPath(id), JSON.stringify(versions));
      return true;
    }
  };

  // shared/editor/bridge.js
  function localStorageAdapter() {
    const K = "sketchdoc:";
    return {
      read: async (p) => localStorage.getItem(K + p),
      write: async (p, t) => {
        localStorage.setItem(K + p, t);
      },
      remove: async (p) => {
        localStorage.removeItem(K + p);
      },
      list: async (dir) => Object.keys(localStorage).filter((k) => k.startsWith(`${K}${dir}/`)).map((k) => k.slice(K.length + dir.length + 1))
    };
  }
  function download(name, mime, text) {
    const url = URL.createObjectURL(new Blob([text], { type: mime }));
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2e3);
  }
  function pickFile(accept) {
    return new Promise((resolve) => {
      const input = document.createElement("input");
      input.type = "file";
      input.accept = accept;
      input.onchange = () => resolve(input.files && input.files[0] ? input.files[0] : null);
      input.click();
    });
  }
  function webFallbackHost() {
    const store = new DocStore(localStorageAdapter());
    const methods = {
      "app.info": async () => ({ platform: "web", version: "web" }),
      "store.list": () => store.list(),
      "store.get": ({ id }) => store.get(id),
      "store.create": (p) => store.create(p || {}),
      "store.put": (p) => store.put(p),
      "store.remove": ({ id }) => store.remove(id),
      "position.get": ({ id }) => store.getPosition(id),
      "position.put": ({ id, position }) => store.putPosition(id, position || {}),
      "versions.get": ({ id }) => store.getVersions(id),
      "versions.put": ({ id, versions }) => store.putVersions(id, versions),
      "file.import": async () => {
        const f = await pickFile(".txt,.md,.markdown,.html,.htm");
        if (!f) return null;
        const text = await f.text();
        const ext = /\.([^.]+)$/.exec(f.name)?.[1]?.toLowerCase();
        const doc = ext === "md" || ext === "markdown" ? markdownToDoc(text) : ext === "html" || ext === "htm" ? htmlToDoc(text) : textToDoc(text);
        return { title: f.name.replace(/\.[^.]+$/, ""), html: docToHtml(doc), warnings: [] };
      },
      "file.export": async ({ format, title, html }) => {
        const doc = htmlToDoc(html);
        const name = safeFileName(title, DEFAULT_TITLE);
        if (format === "md") download(`${name}.md`, "text/markdown", docToMarkdown(doc));
        else if (format === "html") download(`${name}.html`, "text/html", docToStandaloneHtml(doc, title || name));
        else if (format === "txt") download(`${name}.txt`, "text/plain", docToText(doc));
        else throw new Error("웹 미리보기에서는 Word·PDF 저장을 지원하지 않아요. 설치한 앱에서 사용해 주세요.");
        return { saved: true, fileName: `${name}.${format}`, size: 0 };
      },
      "image.pick": async () => {
        const f = await pickFile("image/*");
        if (!f) return null;
        return new Promise((res) => {
          const r = new FileReader();
          r.onload = () => res(r.result);
          r.readAsDataURL(f);
        });
      },
      "link.open": async ({ url }) => {
        window.open(url, "_blank", "noopener");
        return true;
      }
    };
    return { call: (m, p) => methods[m] ? methods[m](p || {}) : Promise.reject(new Error(`알 수 없는 요청: ${m}`)) };
  }
  function getHost() {
    const injected = window.SketchDocHost;
    if (injected && typeof injected.call === "function") return injected;
    return webFallbackHost();
  }
  function messageOf(e, fallback = "문제가 생겼어요. 잠시 뒤에 다시 시도해 주세요.") {
    const m = e && (e.message || (typeof e === "string" ? e : ""));
    return m && !/^(Error|undefined)$/.test(m) ? String(m).replace(/^Error invoking remote method '[^']+': (Error: )?/, "") : fallback;
  }

  // shared/editor/util.js
  function h(tag, props, ...children) {
    const el = document.createElement(tag);
    if (props) {
      for (const [k, v] of Object.entries(props)) {
        if (v === void 0 || v === null || v === false) continue;
        if (k === "class") el.className = v;
        else if (k === "style" && typeof v === "object") Object.assign(el.style, v);
        else if (k === "html") el.innerHTML = v;
        else if (k.startsWith("on") && typeof v === "function") el.addEventListener(k.slice(2).toLowerCase(), v);
        else if (v === true) el.setAttribute(k, "");
        else el.setAttribute(k, String(v));
      }
    }
    for (const c of children.flat()) {
      if (c === null || c === void 0 || c === false) continue;
      el.append(c.nodeType ? c : document.createTextNode(String(c)));
    }
    return el;
  }
  var P = (d) => `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
  var ICONS = {
    undo: P('<path d="M9 14 4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 0 12h-3"/>'),
    redo: P('<path d="m15 14 5-5-5-5"/><path d="M20 9H10a6 6 0 0 0 0 12h3"/>'),
    bold: P('<path d="M7 5h6a3.5 3.5 0 0 1 0 7H7z"/><path d="M7 12h7a3.5 3.5 0 0 1 0 7H7z"/>'),
    italic: P('<path d="M19 4h-9"/><path d="M14 20H5"/><path d="m15 4-6 16"/>'),
    underline: P('<path d="M6 4v7a6 6 0 0 0 12 0V4"/><path d="M4 21h16"/>'),
    ul: P('<path d="M9 6h11M9 12h11M9 18h11"/><circle cx="4.5" cy="6" r="1" fill="currentColor"/><circle cx="4.5" cy="12" r="1" fill="currentColor"/><circle cx="4.5" cy="18" r="1" fill="currentColor"/>'),
    ol: P('<path d="M10 6h10M10 12h10M10 18h10"/><path d="M4 5.5 5.5 4.5V9M4 13.5c0-1 1.5-1.3 1.7-.4.2.8-1.7 1.6-1.7 2.9h2M4 19.5h2l-1 1.3c1 0 1.2 1.7-.2 1.7H4"/>'),
    left: P('<path d="M4 6h16M4 10h10M4 14h16M4 18h10"/>'),
    center: P('<path d="M4 6h16M7 10h10M4 14h16M7 18h10"/>'),
    right: P('<path d="M4 6h16M10 10h10M4 14h16M10 18h10"/>'),
    table: P('<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 10h18M3 15h18M9 4v16M15 4v16"/>'),
    image: P('<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="1.8"/><path d="m21 16-5-5-8 8"/>'),
    link: P('<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>'),
    find: P('<circle cx="11" cy="11" r="6.5"/><path d="m20 20-4.2-4.2"/>'),
    toc: P('<path d="M8 6h12M8 12h12M8 18h12"/><path d="M3.5 6h.01M3.5 12h.01M3.5 18h.01" stroke-width="3"/>'),
    history: P('<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/><path d="M12 7v5l3 2"/>'),
    next: P('<path d="m9 18 6-6-6-6"/>'),
    back: P('<path d="m15 18-6-6 6-6"/>'),
    export: P('<path d="M12 15V3"/><path d="m7 8 5-5 5 5"/><path d="M5 13v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6"/>'),
    trash: P('<path d="M4 7h16"/><path d="M10 11v6M14 11v6"/><path d="M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12"/><path d="M9 7V4h6v3"/>'),
    open: P('<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>'),
    caret: P('<path d="m6 9 6 6 6-6"/>'),
    check: P('<path d="m5 12 5 5 9-10"/>'),
    close: P('<path d="M6 6l12 12M18 6 6 18"/>'),
    up: P('<path d="m6 15 6-6 6 6"/>'),
    down: P('<path d="m6 9 6 6 6-6"/>'),
    external: P('<path d="M14 4h6v6"/><path d="M20 4 10 14"/><path d="M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>')
  };
  var icon = (name) => h("span", { class: "ico", html: ICONS[name] || "" });
  var debounce = (fn, ms) => {
    let t;
    const d = (...a) => {
      clearTimeout(t);
      t = setTimeout(() => fn(...a), ms);
    };
    d.flush = (...a) => {
      clearTimeout(t);
      fn(...a);
    };
    d.cancel = () => clearTimeout(t);
    return d;
  };
  function formatWhen(t, now = Date.now()) {
    const d = new Date(t);
    const n = new Date(now);
    const hm = `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
    const day = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
    const diff = Math.round((day(n) - day(d)) / 864e5);
    if (diff === 0) return `오늘 ${hm}`;
    if (diff === 1) return `어제 ${hm}`;
    if (d.getFullYear() === n.getFullYear()) return `${d.getMonth() + 1}월 ${d.getDate()}일 ${hm}`;
    return `${d.getFullYear()}년 ${d.getMonth() + 1}월 ${d.getDate()}일`;
  }

  // shared/editor/ui.js
  var toastEl;
  var toastTimer;
  function toast(message, { ms = 2600, kind = "" } = {}) {
    if (!toastEl) {
      toastEl = h("div", { class: "toast", role: "status", "aria-live": "polite" });
      document.body.append(toastEl);
    }
    toastEl.textContent = message;
    toastEl.className = `toast show ${kind}`;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toastEl.className = "toast";
    }, ms);
  }
  function openSheet({ title, body, actions = [], wide = false, onClose, dismissable = true }) {
    const previouslyFocused = document.activeElement;
    const close = () => {
      overlay.remove();
      document.removeEventListener("keydown", onKey, true);
      if (onClose) onClose();
      if (previouslyFocused && previouslyFocused.focus && previouslyFocused !== document.body && document.contains(previouslyFocused)) {
        try {
          previouslyFocused.focus({ preventScroll: true });
        } catch {
        }
      }
    };
    const bodyEl = h("div", { class: "sheet-body" }, body);
    const sheet = h(
      "div",
      { class: `sheet${wide ? " wide" : ""}`, role: "dialog", "aria-modal": "true", "aria-label": title || "대화상자" },
      h(
        "div",
        { class: "sheet-head" },
        h("h2", null, title || ""),
        dismissable && h("button", { class: "icon-btn", "aria-label": "닫기", onclick: close }, icon("close"))
      ),
      bodyEl,
      actions.length ? h("div", { class: "sheet-actions" }, actions.map((a) => h("button", { class: `btn ${a.kind || "secondary"}`, onclick: () => a.onClick && a.onClick(close) }, a.label))) : null
    );
    const overlay = h("div", { class: "overlay", onmousedown: (e) => {
      if (e.target === overlay && dismissable) close();
    } }, sheet);
    const onKey = (e) => {
      if (e.key === "Escape" && dismissable) {
        e.stopPropagation();
        close();
      }
    };
    document.addEventListener("keydown", onKey, true);
    document.body.append(overlay);
    const first = sheet.querySelector("input, textarea");
    if (first) setTimeout(() => first.focus(), 30);
    return { close, el: sheet, body: bodyEl };
  }
  function confirmSheet({ title, message, confirmLabel = "확인", danger = false, cancelLabel = "취소" }) {
    return new Promise((resolve) => {
      let answered = false;
      const done = (v, close) => {
        answered = true;
        close();
        resolve(v);
      };
      openSheet({
        title,
        body: h("p", { class: "sheet-text" }, message),
        actions: [
          { label: cancelLabel, kind: "secondary", onClick: (c) => done(false, c) },
          { label: confirmLabel, kind: danger ? "danger-solid" : "primary", onClick: (c) => done(true, c) }
        ],
        onClose: () => {
          if (!answered) resolve(false);
        }
      });
    });
  }
  function messageSheet({ title, message, okLabel = "확인" }) {
    return new Promise((resolve) => {
      openSheet({ title, body: h("p", { class: "sheet-text" }, message), actions: [{ label: okLabel, kind: "primary", onClick: (c) => {
        c();
        resolve();
      } }], onClose: resolve });
    });
  }
  function openMenu(anchor, items) {
    document.querySelectorAll(".menu").forEach((m) => m.remove());
    const menu = h("div", { class: "menu", role: "menu" }, items.map((it) => h("button", {
      class: `menu-item${it.active ? " active" : ""} ${it.className || ""}`,
      role: "menuitem",
      onmousedown: (e) => e.preventDefault(),
      onclick: () => {
        close();
        it.onClick();
      }
    }, it.label)));
    const close = () => {
      menu.remove();
      document.removeEventListener("mousedown", outside, true);
      document.removeEventListener("touchstart", outside, true);
    };
    const outside = (e) => {
      if (!menu.contains(e.target) && !anchor.contains(e.target)) close();
    };
    document.body.append(menu);
    const r = anchor.getBoundingClientRect();
    menu.style.top = `${Math.min(r.bottom + 6, window.innerHeight - menu.offsetHeight - 8)}px`;
    menu.style.left = `${Math.max(8, Math.min(r.left, window.innerWidth - menu.offsetWidth - 8))}px`;
    setTimeout(() => {
      document.addEventListener("mousedown", outside, true);
      document.addEventListener("touchstart", outside, true);
    }, 0);
    return close;
  }

  // shared/editor/home.js
  var TABS = [
    { id: "home", name: "홈", icon: "🏠" },
    { id: "files", name: "파일", icon: "📁" },
    { id: "search", name: "검색", icon: "🔍" },
    { id: "tools", name: "도구", icon: "🧰" }
  ];
  var CATEGORIES = [["create", "새 문서"], ["convert", "불러오기·변환"], ["doc", "문서 도구"]];
  var CONVERT = {
    docx: ["📘", "Word로 변환", "한글·텍스트 파일을 Word 문서(.docx)로 바꿔요"],
    pdf: ["📕", "PDF로 변환", "한글·Word 파일을 어디서나 똑같이 보이는 PDF로 바꿔요"],
    md: ["📑", "Markdown으로 변환", "개발·메모 앱에서 쓰는 텍스트로 바꿔요"],
    html: ["🌐", "웹 페이지로 변환", "브라우저에서 바로 열리는 파일 하나로 만들어요"],
    txt: ["🔤", "글자만 뽑기", "서식을 빼고 글자만 텍스트 파일로 저장해요"]
  };
  var TOOLS = [
    ...TEMPLATES.map((t) => ({ id: `new-${t.id}`, cat: "create", icon: t.icon, name: t.name, desc: t.desc, template: t })),
    { id: "import", cat: "convert", icon: "📂", name: "파일 불러오기", desc: "한글(HWP·HWPX), Word, TXT, Markdown 파일을 열어 고쳐요" },
    ...EXPORT_FORMATS.map((f) => ({ id: `to-${f.id}`, cat: "convert", icon: CONVERT[f.id][0], name: CONVERT[f.id][1], desc: CONVERT[f.id][2], format: f })),
    { id: "find", cat: "doc", icon: "🔎", name: "찾기·바꾸기", desc: "문서에서 낱말을 찾아 한꺼번에 바꿔요", panel: "find" },
    { id: "toc", cat: "doc", icon: "🗂️", name: "목차", desc: "제목을 모아 목차를 보고 문서에 넣어요", panel: "toc" },
    { id: "history", cat: "doc", icon: "🕘", name: "버전 기록", desc: "예전 상태를 미리 보고 되돌려요", panel: "history" }
  ];
  var tool = (id) => TOOLS.find((t) => t.id === id);
  var QUICK = [["new-blank", "새 문서"], ["import", "파일 열기"], ["new-report", "보고서"], ["new-minutes", "회의록"], ["to-pdf", "PDF 변환"], ["to-docx", "Word 변환"]];
  var titleOf = (d) => d.title || DEFAULT_TITLE;
  var charsOf = (d) => `${(d.chars || 0).toLocaleString("ko-KR")}자`;
  function createHome(app) {
    let tab = "home";
    let category = "create";
    let query = "";
    let visit = 0;
    const loadDocs = async () => {
      try {
        return await app.call("store.list");
      } catch (e) {
        toast(messageOf(e));
        return [];
      }
    };
    const setView = (cls, ...children) => {
      app.state.view = "home";
      document.body.className = `view-home ${cls}`;
      app.root.replaceChildren(...children);
      app.root.scrollTop = 0;
    };
    const docRow = (d) => h(
      "li",
      { class: "file-row" },
      h(
        "button",
        { class: "doc-row", onclick: () => app.openDocument(d.id) },
        h("span", { class: "thumb", "aria-hidden": "true" }, "DOC"),
        h("span", { class: "doc-main" }, h("span", { class: "doc-title" }, titleOf(d)), h("span", { class: "doc-meta" }, `${formatWhen(d.updatedAt)} · ${charsOf(d)}`))
      ),
      h("button", { class: "icon-btn more", "aria-label": `${titleOf(d)} 더 보기`, title: "더 보기", onclick: () => docMenu(d) }, "⋯")
    );
    const docList = (docs) => h("ul", { class: "doc-list" }, docs.map(docRow));
    const emptyDocs = () => h("div", { class: "empty" }, h("strong", null, "아직 문서가 없어요"), h("span", null, "새 문서를 쓰거나 파일을 불러오면 여기에 모두 모여요."));
    const toolCard = (t, onclick = () => openTool(t)) => h(
      "button",
      { class: "tool-card", "data-tool": t.id, onclick },
      h("span", { class: "tool-icon", "aria-hidden": "true" }, t.icon),
      h("span", { class: "tool-name" }, t.name),
      h("span", { class: "tool-desc" }, t.desc)
    );
    const toolGrid = (tools, pick) => h("div", { class: "tool-grid" }, tools.map((t) => toolCard(t, pick && (() => pick(t)))));
    function docMenu(d) {
      const item = (label, run, cls = "") => h("button", { class: `action ${cls}`, onclick: () => {
        sheet.close();
        run();
      } }, label);
      const sheet = openSheet({ title: titleOf(d), body: h(
        "div",
        { class: "action-list" },
        item("이어서 쓰기", () => app.openDocument(d.id)),
        item("저장 / 공유", () => shareSheet(d)),
        item("다른 작업 하기", () => showDocument(d)),
        item("삭제", () => app.deleteDocument(d), "danger")
      ) });
    }
    function shareSheet(d) {
      const sheet = openSheet({ title: "저장 / 공유", wide: true, body: h("div", { class: "fmt-list" }, EXPORT_FORMATS.map((f) => h(
        "button",
        { class: "fmt-card", onclick: () => {
          sheet.close();
          exportSaved(f, d.id);
        } },
        h("span", { class: "fmt-ext" }, `.${f.ext}`),
        h("span", { class: "fmt-main" }, h("strong", null, f.label), h("small", null, f.hint))
      ))) });
    }
    async function exportSaved(format, id) {
      let doc;
      try {
        doc = await app.call("store.get", { id });
      } catch (e) {
        toast(messageOf(e));
        return false;
      }
      if (!doc) {
        toast("문서를 찾지 못했어요");
        return false;
      }
      return app.exportFile(format, async () => ({ title: titleOf(doc), html: doc.html }));
    }
    function openTool(t) {
      if (t.template) app.newFromTemplate(t.template);
      else if (t.id === "import") app.importFile();
      else showTool(t);
    }
    const heading = (text) => h("h1", { class: "big-title" }, text);
    function homeTab(docs) {
      const last = docs[0];
      const info = (emoji, title, text, onclick, cls = "") => h(
        "button",
        { class: `info-card ${cls}`, onclick },
        h("span", { class: "info-pic", "aria-hidden": "true" }, emoji),
        h("span", { class: "info-text" }, h("strong", null, title), h("span", null, text))
      );
      return [
        h("header", { class: "brand" }, h("span", { class: "logo", "aria-hidden": "true" }, "✎"), h("span", null, "SketchDoc")),
        heading("환영합니다"),
        h(
          "div",
          { class: "hscroll info-cards" },
          last && info("✍️", "이어서 쓰기", `${titleOf(last)} · ${formatWhen(last.updatedAt)}`, () => app.openDocument(last.id), "resume-card"),
          info("📂", "한글 파일도 열려요", "HWP·HWPX·Word 파일을 불러와 바로 고칠 수 있어요.", app.importFile),
          info("📄", "템플릿으로 시작하기", "보고서·회의록·이력서·편지 틀이 준비돼 있어요.", () => {
            category = "create";
            show("tools");
          }),
          info("🔒", "내 기기 안에서만", "광고·워터마크·로그인이 없고, 문서는 서버로 전송되지 않아요.", () => show("files"))
        ),
        h("h2", { class: "section-title" }, "무엇을 하시겠습니까?"),
        h("div", { class: "hscroll quick" }, QUICK.map(([id, label]) => h("button", { class: "quick-btn", "data-tool": id, onclick: () => openTool(tool(id)) }, h("span", { class: "quick-tile", "aria-hidden": "true" }, tool(id).icon), h("span", null, label)))),
        h("div", { class: "underline-tabs" }, h("h2", { class: "on" }, "최근 작업")),
        docs.length ? docList(docs) : emptyDocs()
      ];
    }
    function filesTab(docs) {
      const place = (emoji, name, onclick) => h("button", { class: "place", onclick }, h("span", { "aria-hidden": "true" }, emoji), h("span", { class: "place-name" }, name), h("span", { class: "chev", "aria-hidden": "true" }, icon("next")));
      const desktop = !["ios", "web"].includes(app.state.info.platform);
      return [
        heading("파일 위치"),
        place(desktop ? "💻" : "📱", desktop ? "이 컴퓨터에서 불러오기" : "파일 앱에서 불러오기", app.importFile),
        h("p", { class: "hint" }, `한글(HWP·HWPX) · Word · TXT · Markdown${desktop ? " · 파일을 이 창에 끌어다 놓아도 열려요." : ""}`),
        h("h2", { class: "small-title" }, `이 앱에 저장된 파일 ${docs.length ? `${docs.length}개` : ""}`),
        docs.length ? docList(docs) : emptyDocs()
      ];
    }
    function searchTab(docs) {
      const results = h("div", { class: "results", "aria-live": "polite" });
      const update = () => {
        const q = query.trim().toLowerCase();
        if (!q) {
          results.replaceChildren(h("p", { class: "center-note" }, "문서 제목이나 앞부분, 도구 이름을 입력해 보세요"));
          return;
        }
        const has = (...s) => s.join(" ").toLowerCase().includes(q);
        const tools = TOOLS.filter((t) => has(t.name, t.desc));
        const files = docs.filter((d) => has(titleOf(d), d.preview || ""));
        results.replaceChildren(...[
          files.length > 0 && h("h2", { class: "small-title" }, `파일 ${files.length}개`),
          files.length > 0 && docList(files),
          tools.length > 0 && h("h2", { class: "small-title" }, "도구"),
          tools.length > 0 && toolGrid(tools),
          !files.length && !tools.length && h("p", { class: "center-note" }, "찾는 결과가 없어요")
        ].filter(Boolean));
      };
      update();
      return [
        h("h1", { class: "sr-only" }, "검색"),
        h("input", { class: "search-pill", type: "search", value: query, placeholder: "문서와 도구 찾기", "aria-label": "문서와 도구 찾기", oninput: (e) => {
          query = e.target.value;
          update();
        } }),
        results
      ];
    }
    function toolsTab() {
      const grid = h("div");
      const tabs = CATEGORIES.map(([id, name]) => h("button", { onclick: () => {
        category = id;
        paint();
      } }, name));
      const paint = () => {
        tabs.forEach((b, i) => {
          const on = CATEGORIES[i][0] === category;
          b.classList.toggle("on", on);
          b.setAttribute("aria-pressed", String(on));
        });
        grid.replaceChildren(toolGrid(TOOLS.filter((t) => t.cat === category)));
      };
      paint();
      return [heading("도구"), h("div", { class: "underline-tabs hscroll" }, tabs), grid];
    }
    async function show(next = tab) {
      tab = next;
      const mine = ++visit;
      const docs = tab === "tools" ? [] : await loadDocs();
      if (mine !== visit) return;
      const body = { home: homeTab, files: filesTab, search: searchTab, tools: toolsTab }[tab](docs);
      setView(
        `tab-${tab}`,
        h("main", { class: "home with-tabs" }, body),
        h("nav", { class: "tabbar", "aria-label": "메뉴" }, TABS.map((t) => h(
          "button",
          { class: t.id === tab ? "on" : "", "aria-current": t.id === tab ? "page" : void 0, onclick: () => show(t.id) },
          h("span", { class: "tab-icon", "aria-hidden": "true" }, t.icon),
          h("span", null, t.name)
        )))
      );
    }
    const page = (...children) => {
      visit++;
      setView("page-view", h("main", { class: "home task" }, h("button", { class: "text-back", onclick: () => show() }, icon("back"), "뒤로"), children));
    };
    function showTool(t, preset) {
      let picked = preset ? { id: preset.id, title: titleOf(preset) } : null;
      let running = false;
      const chosen = h("p", { class: "picked", role: "status" });
      const result = h("div");
      const run = h("button", { class: "btn primary big run", onclick: execute }, "실행하기");
      const paint = () => {
        chosen.textContent = picked ? `선택한 문서: ${picked.title}` : "";
        chosen.hidden = !picked;
        run.disabled = !picked;
      };
      const choose = (p) => {
        picked = p;
        result.replaceChildren();
        paint();
      };
      async function pickFile2() {
        if (running) return;
        running = true;
        try {
          const res = await app.call("file.import");
          if (res) choose({ title: res.title || DEFAULT_TITLE, imported: res });
        } catch (e) {
          await messageSheet({ title: "불러오지 못했어요", message: messageOf(e) });
        } finally {
          running = false;
        }
      }
      async function pickSaved() {
        const docs = await loadDocs();
        if (!docs.length) {
          toast("아직 저장된 문서가 없어요");
          return;
        }
        const sheet = openSheet({ title: "문서 고르기", body: h("div", { class: "action-list" }, docs.map((d) => h("button", { class: "action pick", onclick: () => {
          sheet.close();
          choose({ id: d.id, title: titleOf(d) });
        } }, h("strong", null, titleOf(d)), h("small", null, `${formatWhen(d.updatedAt)} · ${charsOf(d)}`)))) });
      }
      async function execute() {
        if (running || !picked) return;
        running = true;
        run.disabled = true;
        try {
          if (t.panel) {
            await app.openPanel(picked.id, t.panel);
            return;
          }
          const source = picked;
          if (source.imported) {
            const doc = await app.createFromImport(source.imported, { open: false });
            source.id = doc.id;
            source.warnings = source.imported.warnings || [];
            source.imported = null;
          }
          if (await exportSaved(t.format, source.id)) showResult(source);
        } catch (e) {
          await messageSheet({ title: "작업을 끝내지 못했어요", message: messageOf(e) });
        } finally {
          running = false;
          run.disabled = !picked;
        }
      }
      function showResult(source) {
        result.replaceChildren(h(
          "section",
          { class: "result-card" },
          h("strong", null, `✅ ${t.format.label} 파일을 만들었어요`),
          source.warnings && source.warnings.length > 0 && h("p", { class: "hint" }, source.warnings.join(" ")),
          h(
            "div",
            { class: "result-actions" },
            h("button", { class: "btn secondary", onclick: () => app.openDocument(source.id) }, "문서 열기"),
            h("button", { class: "btn secondary", onclick: () => exportSaved(t.format, source.id) }, "다시 저장·공유"),
            h("button", { class: "btn primary", onclick: () => showDocument(source) }, "이어서 작업")
          )
        ));
        result.scrollIntoView({ block: "nearest" });
      }
      paint();
      page(
        h("h1", { class: "task-title" }, t.name),
        h("p", { class: "task-desc" }, t.desc),
        t.format && h("button", { class: "btn secondary big", onclick: pickFile2 }, "📂 파일 선택하기"),
        h("button", { class: `btn secondary${t.format ? "" : " big"}`, onclick: pickSaved }, "이 앱의 문서에서 고르기"),
        chosen,
        run,
        result
      );
    }
    async function showDocument({ id }) {
      const d = (await loadDocs()).find((x) => x.id === id);
      if (!d) {
        toast("문서를 찾지 못했어요");
        show();
        return;
      }
      page(
        h("h1", { class: "file-title" }, titleOf(d)),
        h("p", { class: "task-desc" }, `${formatWhen(d.updatedAt)} · ${charsOf(d)}`),
        h("div", { class: "result-actions" }, h("button", { class: "btn primary", onclick: () => app.openDocument(d.id) }, "이어서 쓰기"), h("button", { class: "btn secondary", onclick: () => shareSheet(d) }, "저장 / 공유")),
        h("h2", { class: "file-section" }, "이어서 작업하기"),
        toolGrid(TOOLS.filter((t) => t.panel || t.format), (t) => t.panel ? app.openPanel(d.id, t.panel) : showTool(t, d))
      );
    }
    return { show };
  }

  // shared/editor/find.js
  var BLOCK = "P,H1,H2,H3,LI,TD,TH,BLOCKQUOTE,PRE,DIV";
  var blockOf = (node, root) => {
    let n = node.parentElement;
    while (n && n !== root) {
      if (n.matches && n.matches(BLOCK)) return n;
      n = n.parentElement;
    }
    return root;
  };
  function collectText(root) {
    const segs = [];
    let text = "";
    let prevBlock = null;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
      acceptNode: (n) => n.parentElement && n.parentElement.closest('nav.toc, [contenteditable="false"]') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT
    });
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const b = blockOf(n, root);
      if (prevBlock && b !== prevBlock) text += "\n";
      prevBlock = b;
      segs.push({ node: n, from: text.length, to: text.length + n.data.length });
      text += n.data;
    }
    return { text, segs };
  }
  function rangeFor(segs, start, end) {
    const range = document.createRange();
    let s = false;
    for (const seg of segs) {
      if (!s && start >= seg.from && start < seg.to) {
        range.setStart(seg.node, start - seg.from);
        s = true;
      }
      if (s && end > seg.from && end <= seg.to) {
        range.setEnd(seg.node, end - seg.from);
        return range;
      }
    }
    return null;
  }
  var highlightsSupported = () => typeof CSS !== "undefined" && !!CSS.highlights && typeof Highlight !== "undefined";
  function setHighlight(name, ranges) {
    if (!highlightsSupported()) return;
    if (!ranges || !ranges.length) CSS.highlights.delete(name);
    else CSS.highlights.set(name, new Highlight(...ranges));
  }
  var PLACEHOLDER_RE = /\[[^[\]\n]{1,60}\]/g;

  // shared/editor/editor.js
  var host = getHost();
  var S = {
    info: { platform: "web" },
    doc: null,
    // { id, title, createdAt }
    versions: [],
    titleTouched: true,
    saveState: "saved",
    // 'saved' | 'dirty' | 'saving' | 'error'
    lastSaved: 0,
    lastHtml: "",
    outlineOpen: false,
    findOpen: false,
    busy: false,
    tipDismissed: false
  };
  var $app = document.getElementById("app");
  var ed;
  var els = {};
  var savedRange = null;
  var selectedImg = null;
  var lastTocSig = "";
  var call = (m, p) => host.call(m, p);
  var isWide = () => window.innerWidth >= 960;
  function fitViewport() {
    const vv = window.visualViewport;
    document.documentElement.style.setProperty("--vvh", `${Math.round(vv ? vv.height : window.innerHeight)}px`);
    if (vv && vv.offsetTop) window.scrollTo(0, 0);
  }
  if (window.visualViewport) {
    window.visualViewport.addEventListener("resize", fitViewport);
    window.visualViewport.addEventListener("scroll", fitViewport);
  }
  window.addEventListener("resize", fitViewport);
  fitViewport();
  var home = createHome({
    root: $app,
    state: S,
    call,
    openDocument,
    newFromTemplate,
    importFile,
    createFromImport,
    deleteDocument,
    exportFile,
    async openPanel(id, panel) {
      await openDocument(id);
      if (!S.doc || S.doc.id !== id) return;
      if (panel === "find") toggleFind(true);
      else if (panel === "toc") toggleOutline(true);
      else await openHistory();
    }
  });
  var renderHome = () => home.show();
  async function deleteDocument(d) {
    const ok = await confirmSheet({ title: "문서를 삭제할까요?", message: `"${d.title || DEFAULT_TITLE}" 문서와 버전 기록이 모두 지워지고, 되돌릴 수 없어요.`, confirmLabel: "삭제", danger: true });
    if (!ok) return;
    try {
      await call("store.remove", { id: d.id });
      toast("삭제했어요");
    } catch (e) {
      toast(messageOf(e));
    }
    renderHome();
  }
  async function newFromTemplate(t) {
    if (S.busy) return;
    const html = normalizeHtml(templateHtml(t.id));
    const title = t.id === "blank" ? DEFAULT_TITLE : t.name;
    const doc = await call("store.create", { title, html });
    const v = makeVersion({ html, title, kind: "start", label: t.id === "blank" ? "새 문서" : `${t.name} 템플릿으로 시작` });
    await call("versions.put", { id: doc.id, versions: [v] });
    await openDocument(doc.id, { fresh: t.id });
  }
  async function importFile() {
    if (S.busy) return;
    try {
      S.busy = true;
      const res = await call("file.import");
      if (!res) return;
      await createFromImport(res);
    } catch (e) {
      await messageSheet({ title: "불러오지 못했어요", message: messageOf(e) });
    } finally {
      S.busy = false;
    }
  }
  async function createFromImport(res, { open = true } = {}) {
    const doc = await call("store.create", { title: res.title || DEFAULT_TITLE, html: res.html });
    const v = makeVersion({ html: res.html, title: doc.title, kind: "import", label: "불러온 직후" });
    await call("versions.put", { id: doc.id, versions: [v] });
    if (!open) return doc;
    await openDocument(doc.id);
    if (res.warnings && res.warnings.length) await messageSheet({ title: "일부는 가져오지 못했어요", message: res.warnings.join("\n") });
    else toast("불러왔어요");
    return doc;
  }
  function tbtn(name, label, onClick, { id, toggle = false } = {}) {
    const b = h("button", {
      class: "tbtn",
      id,
      type: "button",
      "aria-label": label,
      title: label,
      "aria-pressed": toggle ? "false" : void 0,
      onmousedown: (e) => e.preventDefault(),
      onclick: onClick
    }, icon(name), h("span", { class: "tlabel" }, label));
    return b;
  }
  var sep = () => h("span", { class: "tsep", "aria-hidden": "true" });
  function buildEditor() {
    const styleBtn = h(
      "button",
      { class: "tbtn style-btn", type: "button", "aria-label": "글 스타일", title: "글 스타일 (제목·본문·인용)", onmousedown: (e) => e.preventDefault(), onclick: () => openStyleMenu(styleBtn) },
      h("span", { class: "style-name" }, "본문"),
      icon("caret"),
      h("span", { class: "tlabel" }, "스타일")
    );
    els.styleName = styleBtn.querySelector(".style-name");
    els.title = h("input", {
      class: "title-input",
      type: "text",
      value: "",
      placeholder: "문서 제목",
      "aria-label": "문서 제목",
      maxlength: "120",
      oninput: () => {
        S.titleTouched = true;
        markDirty();
      },
      onkeydown: (e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          ed.focus();
        }
      }
    });
    els.status = h("span", { class: "save-status", role: "status" });
    els.toolbar = h(
      "div",
      { class: "toolbar", role: "toolbar", "aria-label": "서식 도구" },
      tbtn("undo", "실행 취소", () => exec("undo")),
      tbtn("redo", "다시 실행", () => exec("redo")),
      sep(),
      styleBtn,
      sep(),
      tbtn("bold", "굵게", () => exec("bold"), { id: "b-bold", toggle: true }),
      tbtn("italic", "기울임", () => exec("italic"), { id: "b-italic", toggle: true }),
      tbtn("underline", "밑줄", () => exec("underline"), { id: "b-underline", toggle: true }),
      sep(),
      tbtn("ul", "글머리표", () => exec("insertUnorderedList"), { id: "b-ul", toggle: true }),
      tbtn("ol", "번호", () => exec("insertOrderedList"), { id: "b-ol", toggle: true }),
      sep(),
      tbtn("left", "왼쪽", () => exec("justifyLeft"), { id: "b-left", toggle: true }),
      tbtn("center", "가운데", () => exec("justifyCenter"), { id: "b-center", toggle: true }),
      tbtn("right", "오른쪽", () => exec("justifyRight"), { id: "b-right", toggle: true }),
      sep(),
      tbtn("table", "표", openTableSheet),
      tbtn("image", "사진", insertPhoto),
      tbtn("link", "링크", openLinkSheet),
      sep(),
      tbtn("find", "찾기", () => toggleFind(true), { id: "b-find" }),
      tbtn("toc", "목차", () => toggleOutline(), { id: "b-toc", toggle: true }),
      tbtn("history", "버전 기록", openHistory)
    );
    els.ctx = h("div", { class: "ctxbar", hidden: true });
    els.find = buildFindBar();
    els.tip = h(
      "div",
      { class: "tip", hidden: true },
      h("div", null, h("strong", null, "처음이세요?"), " 글을 쓰고, 위쪽 도구로 꾸민 다음, 다 쓰면 오른쪽 위 ", h("b", null, "내보내기"), "를 눌러 저장하세요. 내용은 ", h("b", null, "자동으로 저장"), "돼요."),
      h("div", { class: "tip-sub" }, "템플릿의 [대괄호] 부분은 ", h("kbd", null, "Tab"), " 키로 차례로 이동하며 바로 덮어쓸 수 있어요."),
      h("button", { class: "btn ghost small", onclick: () => {
        S.tipDismissed = true;
        els.tip.hidden = true;
      } }, "알겠어요")
    );
    ed = h("div", { id: "doc", class: "page", contenteditable: "true", spellcheck: "false", role: "textbox", "aria-multiline": "true", "aria-label": "문서 본문", autocapitalize: "off", autocorrect: "off" });
    els.scroller = h("div", { class: "scroller" }, els.tip, ed);
    els.outline = h("aside", { class: "outline", "aria-label": "목차" });
    els.counts = h("span", { class: "counts" });
    els.exportBtn = h("button", { class: "btn primary export-btn", type: "button", onclick: openExport }, icon("export"), h("span", { class: "lbl" }, "내보내기"));
    const back = h("button", { class: "icon-btn back", "aria-label": "문서 목록으로", title: "문서 목록", onclick: goHome }, icon("back"), h("span", { class: "back-label" }, "목록"));
    $app.replaceChildren(h(
      "div",
      { class: "editor" },
      h("header", { class: "topbar" }, back, els.title, els.status, els.exportBtn),
      els.toolbar,
      els.ctx,
      els.find,
      h("div", { class: "workspace" }, els.scroller, els.outline),
      h("footer", { class: "statusbar" }, els.counts, h("span", { class: "privacy" }, "이 기기에만 저장돼요"))
    ));
    bindEditor();
  }
  function bindEditor() {
    document.execCommand("defaultParagraphSeparator", false, "p");
    document.execCommand("styleWithCSS", false, false);
    ed.addEventListener("input", onInput);
    ed.addEventListener("keydown", onKeyDown);
    ed.addEventListener("paste", onPaste);
    ed.addEventListener("click", onEditorClick);
    ed.addEventListener("dragover", (e) => {
      if (e.dataTransfer && [...e.dataTransfer.types].includes("Files")) e.preventDefault();
    });
    ed.addEventListener("drop", onDrop);
    ed.addEventListener("blur", () => {
      if (S.saveState === "dirty") debouncedSave.flush();
    });
  }
  async function openDocument(id, { fresh } = {}) {
    let doc;
    try {
      doc = await call("store.get", { id });
    } catch (e) {
      toast(messageOf(e));
      return;
    }
    if (!doc) {
      toast("문서를 찾지 못했어요");
      renderHome();
      return;
    }
    S.view = "editor";
    document.body.className = "view-editor";
    savedRange = null;
    S.position = null;
    buildEditor();
    S.doc = { id: doc.id, title: doc.title, createdAt: doc.createdAt };
    try {
      S.versions = await call("versions.get", { id });
    } catch {
      S.versions = [];
    }
    S.titleTouched = !(fresh === "blank" || doc.title === DEFAULT_TITLE);
    els.title.value = doc.title || DEFAULT_TITLE;
    setContent(doc.html);
    S.lastHtml = normalizeHtml(ed.innerHTML);
    setSaveState("saved", doc.updatedAt);
    S.findOpen = false;
    S.outlineOpen = isWide();
    applyPanels();
    updateCounts();
    updateToolbarState();
    refreshPlaceholders();
    els.tip.hidden = S.tipDismissed || !(fresh || countText(ed.textContent).chars < 10);
    els.scroller.scrollTop = 0;
    if (fresh === "blank") ed.focus();
    else if (!fresh) await restorePosition(id);
    els.scroller.addEventListener("scroll", rememberPosition, { passive: true });
  }
  function currentPosition() {
    const top = els.scroller.getBoundingClientRect().top;
    const blocks = [...ed.children];
    const i = blocks.findIndex((b) => b.getBoundingClientRect().bottom > top);
    const block = els.scroller.scrollTop < 4 ? 0 : Math.max(i, 0);
    const offset = els.scroller.scrollTop < 4 || i < 0 ? 0 : top - blocks[i].getBoundingClientRect().top;
    const sel = window.getSelection();
    let caret = -1;
    if (sel && sel.rangeCount && ed.contains(sel.focusNode)) {
      const r = document.createRange();
      r.selectNodeContents(ed);
      r.setEnd(sel.focusNode, sel.focusOffset);
      caret = r.toString().length;
    } else if (S.position) caret = S.position.caret;
    return { block, offset, caret };
  }
  function savePosition() {
    rememberPosition.cancel();
    if (!S.doc || S.view !== "editor") return Promise.resolve();
    const p = currentPosition();
    if (S.position && ["block", "offset", "caret"].every((k) => Math.round(S.position[k]) === Math.round(p[k]))) return Promise.resolve();
    S.position = p;
    return call("position.put", { id: S.doc.id, position: p }).catch(() => {
    });
  }
  var rememberPosition = debounce(() => {
    savePosition();
  }, 700);
  document.addEventListener("selectionchange", () => {
    if (S.doc && S.view === "editor") rememberPosition();
  });
  async function restorePosition(id) {
    let p = null;
    try {
      p = await call("position.get", { id });
    } catch {
    }
    if (!p || !S.doc || S.doc.id !== id) return;
    S.position = p;
    if (p.caret >= 0) {
      const walker = document.createTreeWalker(ed, NodeFilter.SHOW_TEXT);
      let left = p.caret;
      let n = walker.nextNode();
      while (n && left > n.length) {
        left -= n.length;
        n = walker.nextNode();
      }
      if (n && !n.parentElement.closest("nav.toc")) {
        savedRange = document.createRange();
        savedRange.setStart(n, left);
        savedRange.collapse(true);
        if (S.info.platform !== "ios") {
          ed.focus({ preventScroll: true });
          restoreSelection();
        }
      }
    }
    const el = ed.children[Math.min(p.block, ed.children.length - 1)];
    if (!el || !p.block && !p.offset) return;
    const jump = () => {
      els.scroller.scrollTop += el.getBoundingClientRect().top - els.scroller.getBoundingClientRect().top + Math.min(p.offset, el.offsetHeight);
    };
    jump();
    const pics = [...ed.querySelectorAll("img")].filter((im) => !im.complete);
    if (pics.length) {
      await Promise.all(pics.map((im) => im.decode().catch(() => {
      })));
      if (S.doc && S.doc.id === id) jump();
    }
  }
  function setContent(html) {
    ed.innerHTML = html && html.trim() ? html : "<p><br></p>";
    lastTocSig = "";
    refreshToc(true);
  }
  async function goHome() {
    if (S.busy) return;
    await savePosition();
    try {
      await saveNow({ snapshot: true });
    } catch {
    }
    S.doc = null;
    S.versions = [];
    setHighlight("sd-find", []);
    setHighlight("sd-find-current", []);
    setHighlight("sd-ph", []);
    renderHome();
  }
  function setSaveState(state, when) {
    S.saveState = state;
    if (when) S.lastSaved = when;
    if (!els.status) return;
    const text = { saved: `저장됨 ${S.lastSaved ? new Date(S.lastSaved).toTimeString().slice(0, 5) : ""}`.trim(), dirty: "수정 중…", saving: "저장 중…", error: "저장 실패 · 다시 시도해요" }[state];
    els.status.textContent = state === "saved" ? `✓ ${text}` : text;
    els.status.className = `save-status ${state}`;
  }
  function markDirty() {
    setSaveState("dirty");
    debouncedSave();
  }
  var debouncedSave = debounce(() => {
    saveNow().catch(() => {
    });
  }, 900);
  function currentHtml() {
    refreshToc();
    return normalizeHtml(ed.innerHTML);
  }
  async function saveNow({ snapshot = false, label = "", kind = "auto" } = {}) {
    if (!S.doc) return;
    debouncedSave.cancel();
    const html = currentHtml();
    const title = (els.title.value || "").trim() || DEFAULT_TITLE;
    const unchanged = html === S.lastHtml && title === S.doc.title;
    if (!unchanged || snapshot) {
      setSaveState("saving");
      try {
        if (!unchanged) {
          await call("store.put", { id: S.doc.id, title, html, createdAt: S.doc.createdAt });
          S.lastHtml = html;
          S.doc.title = title;
        }
        const now = Date.now();
        if (snapshot || shouldAutoSnapshot(S.versions, html, now)) {
          const next = addVersion(S.versions, makeVersion({ html, title, kind, label, now }));
          if (next !== S.versions) {
            S.versions = next;
            await call("versions.put", { id: S.doc.id, versions: next });
          }
        }
        setSaveState("saved", now);
      } catch (e) {
        setSaveState("error");
        toast(`저장하지 못했어요. ${messageOf(e, "저장 공간을 확인해 주세요.")}`, { kind: "error", ms: 4e3 });
        debounce(() => saveNow().catch(() => {
        }), 4e3)();
        throw e;
      }
    } else setSaveState("saved", S.lastSaved || Date.now());
  }
  window.addEventListener("pagehide", () => {
    savePosition();
    if (S.doc && S.saveState !== "saved") saveNow().catch(() => {
    });
  });
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) savePosition();
    if (document.hidden && S.doc && S.saveState !== "saved") saveNow().catch(() => {
    });
  });
  function rememberSelection() {
    const sel = window.getSelection();
    if (sel && sel.rangeCount && ed && ed.contains(sel.anchorNode)) savedRange = sel.getRangeAt(0).cloneRange();
  }
  function restoreSelection() {
    if (!savedRange) return;
    const sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(savedRange);
  }
  function focusEditor() {
    if (document.activeElement !== ed) {
      ed.focus({ preventScroll: true });
      restoreSelection();
    }
  }
  function exec(cmd, value) {
    focusEditor();
    try {
      document.execCommand(cmd, false, value);
    } catch {
    }
    updateToolbarState();
  }
  function insertHtml(html) {
    focusEditor();
    document.execCommand("insertHTML", false, html);
  }
  var BLOCK_NAMES = { P: "본문", DIV: "본문", H1: "제목 1", H2: "제목 2", H3: "제목 3", BLOCKQUOTE: "인용", PRE: "코드" };
  function currentBlock() {
    const sel = window.getSelection();
    let n = sel && sel.anchorNode;
    if (n && n.nodeType === 3) n = n.parentElement;
    while (n && n !== ed) {
      if (/^(H1|H2|H3|BLOCKQUOTE|PRE|P|DIV|LI)$/.test(n.tagName)) return n;
      n = n.parentElement;
    }
    return null;
  }
  var inside = (sel) => {
    const s = window.getSelection();
    let n = s && s.anchorNode;
    if (n && n.nodeType === 3) n = n.parentElement;
    return n && ed.contains(n) ? n.closest(sel) : null;
  };
  function setStyle(kind) {
    focusEditor();
    const bq = inside("blockquote");
    if (kind === "p") {
      let guard = 0;
      while (inside("blockquote") && guard++ < 4) document.execCommand("outdent");
      document.execCommand("formatBlock", false, "p");
    } else if (kind === "blockquote") document.execCommand("formatBlock", false, bq ? "p" : "blockquote");
    else {
      const cur = currentBlock();
      document.execCommand("formatBlock", false, cur && cur.tagName === kind.toUpperCase() ? "p" : kind);
    }
    updateToolbarState();
  }
  function openStyleMenu(anchor) {
    const cur = currentBlock();
    const tag = cur ? cur.tagName === "LI" ? "P" : cur.tagName : "P";
    openMenu(anchor, [
      { label: "본문", onClick: () => setStyle("p"), active: tag === "P" || tag === "DIV", className: "s-body" },
      { label: "제목 1", onClick: () => setStyle("h1"), active: tag === "H1", className: "s-h1" },
      { label: "제목 2", onClick: () => setStyle("h2"), active: tag === "H2", className: "s-h2" },
      { label: "제목 3", onClick: () => setStyle("h3"), active: tag === "H3", className: "s-h3" },
      { label: "인용", onClick: () => setStyle("blockquote"), active: tag === "BLOCKQUOTE", className: "s-quote" }
    ]);
  }
  function updateToolbarState() {
    if (!els.toolbar || S.view !== "editor") return;
    const q = (c2) => {
      try {
        return document.queryCommandState(c2);
      } catch {
        return false;
      }
    };
    const set = (id, on) => {
      const b = document.getElementById(id);
      if (b) {
        b.classList.toggle("on", !!on);
        b.setAttribute("aria-pressed", on ? "true" : "false");
      }
    };
    const focused = ed.contains(window.getSelection().anchorNode);
    set("b-bold", focused && q("bold"));
    set("b-italic", focused && q("italic"));
    set("b-underline", focused && q("underline"));
    set("b-ul", focused && q("insertUnorderedList"));
    set("b-ol", focused && q("insertOrderedList"));
    const c = focused && q("justifyCenter");
    const r = focused && q("justifyRight");
    set("b-center", c);
    set("b-right", r);
    set("b-left", focused && !c && !r);
    const cur = focused ? currentBlock() : null;
    els.styleName.textContent = cur ? cur.tagName === "LI" ? "목록" : BLOCK_NAMES[cur.tagName] || "본문" : "본문";
    updateContextBar();
  }
  function cbtn(label, onClick, danger = false) {
    return h("button", { class: `btn small ${danger ? "danger" : "secondary"}`, type: "button", onmousedown: (e) => e.preventDefault(), onclick: onClick }, label);
  }
  function updateContextBar() {
    if (!els.ctx) return;
    let kind = "";
    let nodes = [];
    if (selectedImg && ed.contains(selectedImg)) {
      kind = "image";
      nodes = [h("span", { class: "ctx-label" }, "사진"), cbtn("작게", () => resizeImage(30)), cbtn("중간", () => resizeImage(60)), cbtn("크게", () => resizeImage(100)), cbtn("삭제", deleteImage, true)];
    } else if (inside("td, th")) {
      kind = "table";
      nodes = [
        h("span", { class: "ctx-label" }, "표"),
        cbtn("위에 행", () => tableOp("rowAbove")),
        cbtn("아래에 행", () => tableOp("rowBelow")),
        cbtn("왼쪽 열", () => tableOp("colLeft")),
        cbtn("오른쪽 열", () => tableOp("colRight")),
        cbtn("행 삭제", () => tableOp("delRow"), true),
        cbtn("열 삭제", () => tableOp("delCol"), true),
        cbtn("표 삭제", () => tableOp("delTable"), true)
      ];
    } else if (inside("a")) {
      const a = inside("a");
      kind = "link";
      nodes = [h("span", { class: "ctx-label" }, "링크"), h("span", { class: "ctx-url" }, a.getAttribute("href") || ""), cbtn("열기", () => openLink(a)), cbtn("고치기", openLinkSheet), cbtn("링크 해제", () => {
        exec("unlink");
      }, true)];
    }
    if (els.ctx.dataset.kind === kind && kind !== "link") return;
    els.ctx.dataset.kind = kind;
    els.ctx.hidden = !kind;
    els.ctx.replaceChildren(...nodes);
  }
  async function openLink(a) {
    const href = a.getAttribute("href") || "";
    if (/^(https?:|mailto:|tel:)/i.test(href)) {
      try {
        await call("link.open", { url: href });
      } catch (e) {
        toast(messageOf(e));
      }
    }
  }
  function onEditorClick(e) {
    const t = e.target;
    if (t.tagName === "IMG") {
      selectImage(t);
      return;
    }
    if (selectedImg) {
      selectedImg.classList.remove("sd-selected");
      selectedImg = null;
      updateContextBar();
    }
    const toc = t.closest && t.closest("nav.toc a");
    if (toc) {
      e.preventDefault();
      const target = ed.querySelector(`[id="${toc.getAttribute("href").slice(1)}"]`);
      if (target) target.scrollIntoView({ behavior: "smooth", block: "start" });
      return;
    }
    const link = t.closest && t.closest("a");
    if (link && (e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      openLink(link);
    }
  }
  function selectImage(img) {
    if (selectedImg) selectedImg.classList.remove("sd-selected");
    selectedImg = img;
    img.classList.add("sd-selected");
    const r = document.createRange();
    r.selectNode(img);
    const sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(r);
    els.ctx.dataset.kind = "";
    updateContextBar();
  }
  function resizeImage(pct) {
    if (!selectedImg) return;
    if (pct >= 100) {
      selectedImg.removeAttribute("data-w");
      selectedImg.style.width = "";
    } else {
      selectedImg.setAttribute("data-w", String(pct));
      selectedImg.style.width = `${pct}%`;
    }
    markDirty();
  }
  function deleteImage() {
    if (!selectedImg) return;
    const p = selectedImg.parentElement;
    selectedImg.remove();
    selectedImg = null;
    if (p && p !== ed && !p.textContent.trim() && !p.querySelector("img")) p.innerHTML = "<br>";
    els.ctx.dataset.kind = "";
    updateContextBar();
    markDirty();
  }
  var onInput = () => {
    if (!ed.firstChild) ed.innerHTML = "<p><br></p>";
    markDirty();
    if (!els.tip.hidden && countText(ed.textContent).chars > 20) els.tip.hidden = true;
    if (!S.titleTouched) autoTitle();
    debouncedCounts();
    debouncedToc();
    debouncedPlaceholders();
    if (S.findOpen) debouncedFind();
  };
  var debouncedCounts = debounce(() => updateCounts(), 250);
  var debouncedToc = debounce(() => refreshToc(), 700);
  var debouncedPlaceholders = debounce(() => refreshPlaceholders(), 400);
  function autoTitle() {
    const first = ed.querySelector("h1, h2, h3") || ed.querySelector("p, li");
    const t = titleFromText(first ? first.textContent : "");
    if (t && t !== DEFAULT_TITLE && !/\[/.test(t)) els.title.value = t;
  }
  function onKeyDown(e) {
    const mod = e.metaKey || e.ctrlKey;
    if (mod && !e.shiftKey && !e.altKey) {
      const k = e.key.toLowerCase();
      if (k === "s") {
        e.preventDefault();
        saveNow({ snapshot: true, kind: "manual", label: "직접 저장" }).then(() => toast("저장했어요 · 자동으로도 계속 저장돼요")).catch(() => {
        });
        return;
      }
      if (k === "f" || k === "h") {
        e.preventDefault();
        toggleFind(true, k === "h");
        return;
      }
      if (k === "k") {
        e.preventDefault();
        openLinkSheet();
        return;
      }
    }
    if (mod && e.altKey && /^[0-3]$/.test(e.key)) {
      e.preventDefault();
      setStyle(e.key === "0" ? "p" : `h${e.key}`);
      return;
    }
    if (e.key === "Tab") {
      e.preventDefault();
      const cell = inside("td, th");
      if (cell) {
        moveInTable(cell, e.shiftKey ? -1 : 1);
        return;
      }
      if (inside("li")) {
        exec(e.shiftKey ? "outdent" : "indent");
        return;
      }
      if (!e.shiftKey && jumpToPlaceholder()) return;
      if (!e.shiftKey) document.execCommand("insertText", false, "    ");
    }
  }
  function jumpToPlaceholder() {
    const { text, segs } = collectText(ed);
    const sel = window.getSelection();
    let from = 0;
    if (sel.rangeCount) {
      const r = sel.getRangeAt(0);
      const seg = segs.find((s) => s.node === r.endContainer);
      if (seg) from = seg.from + r.endOffset;
    }
    PLACEHOLDER_RE.lastIndex = 0;
    let m;
    let first = null;
    let found = null;
    while (m = PLACEHOLDER_RE.exec(text)) {
      if (!first) first = m;
      if (m.index >= from && !(m.index < from && from < m.index + m[0].length)) {
        found = m;
        break;
      }
    }
    found = found || first;
    if (!found) return false;
    const range = rangeFor(segs, found.index, found.index + found[0].length);
    if (!range) return false;
    sel.removeAllRanges();
    sel.addRange(range);
    const rect = range.getBoundingClientRect();
    const box = els.scroller.getBoundingClientRect();
    if (rect.top < box.top + 40 || rect.bottom > box.bottom - 40) els.scroller.scrollTop += rect.top - box.top - box.height / 3;
    return true;
  }
  function onPaste(e) {
    const dt = e.clipboardData;
    if (!dt) return;
    const imgFile = [...dt.files].find((f) => f.type.startsWith("image/"));
    if (imgFile) {
      e.preventDefault();
      fileToDataUri(imgFile).then(addImage).catch((err) => toast(messageOf(err)));
      return;
    }
    e.preventDefault();
    const html = dt.getData("text/html");
    if (html) {
      const clean = normalizeHtml(html).replace(/ id="sd-h-\d+"/g, "").replace(/<nav class="toc"[\s\S]*?<\/nav>/g, "");
      insertHtml(clean === "<p><br></p>" ? "" : clean.replace(/^<p>([\s\S]*)<\/p>$/, (m, inner) => inner.includes("</p>") || inner.includes("<p") ? m : inner));
      return;
    }
    const text = dt.getData("text/plain");
    if (text) {
      const lines = text.replace(/\r\n?/g, "\n").split("\n");
      if (lines.length === 1) document.execCommand("insertText", false, text);
      else insertHtml(lines.map((l) => `<p>${l ? l.replace(/&/g, "&amp;").replace(/</g, "&lt;") : "<br>"}</p>`).join(""));
    }
  }
  async function onDrop(e) {
    const files = e.dataTransfer && [...e.dataTransfer.files];
    if (!files || !files.length) return;
    e.preventDefault();
    const f = files[0];
    if (f.type.startsWith("image/")) {
      try {
        await addImage(await fileToDataUri(f));
      } catch (err) {
        toast(messageOf(err));
      }
      return;
    }
    await importDroppedFile(f);
  }
  async function importDroppedFile(f) {
    try {
      const buf = new Uint8Array(await f.arrayBuffer());
      let bin = "";
      for (let i = 0; i < buf.length; i += 32768) bin += String.fromCharCode(...buf.subarray(i, i + 32768));
      const res = await call("file.importBytes", { name: f.name, base64: btoa(bin) });
      if (S.doc) await saveNow({ snapshot: true }).catch(() => {
      });
      await createFromImport(res);
    } catch (err) {
      await messageSheet({ title: "불러오지 못했어요", message: messageOf(err) });
    }
  }
  window.addEventListener("dragover", (e) => {
    if (e.dataTransfer && [...e.dataTransfer.types].includes("Files")) e.preventDefault();
  });
  window.addEventListener("drop", (e) => {
    if (e.defaultPrevented || !e.dataTransfer || !e.dataTransfer.files.length) return;
    e.preventDefault();
    importDroppedFile(e.dataTransfer.files[0]);
  });
  function fileToDataUri(file) {
    return new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(r.result);
      r.onerror = () => reject(new Error("사진을 읽지 못했어요."));
      r.readAsDataURL(file);
    });
  }
  async function normalizeImage(dataUri) {
    const img = new Image();
    img.src = dataUri;
    try {
      await img.decode();
    } catch {
      throw new Error("이 사진 형식은 사용할 수 없어요. JPEG나 PNG 사진을 골라 주세요.");
    }
    const max = 1600;
    const scale = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
    const mime = /^data:(image\/[a-z+.-]+)/i.exec(dataUri)?.[1]?.toLowerCase() || "";
    if (scale === 1 && (mime === "image/jpeg" || mime === "image/png") && dataUri.length < 9e5) return { src: dataUri, w: img.naturalWidth, h: img.naturalHeight };
    const w = Math.max(1, Math.round(img.naturalWidth * scale));
    const hh = Math.max(1, Math.round(img.naturalHeight * scale));
    const c = document.createElement("canvas");
    c.width = w;
    c.height = hh;
    const ctx = c.getContext("2d");
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, w, hh);
    ctx.drawImage(img, 0, 0, w, hh);
    let out = mime === "image/png" ? c.toDataURL("image/png") : "";
    if (!out || out.length > 9e5) out = c.toDataURL("image/jpeg", 0.86);
    return { src: out, w, h: hh };
  }
  async function addImage(dataUri) {
    const { src } = await normalizeImage(dataUri);
    insertHtml(`<p><img src="${src}" alt=""></p>`);
    const imgs = [...ed.querySelectorAll("img")];
    const last = imgs.find((i) => i.src === src) || imgs[imgs.length - 1];
    if (last) {
      if (!last.parentElement.nextElementSibling) last.parentElement.insertAdjacentHTML("afterend", "<p><br></p>");
      selectImage(last);
    }
    markDirty();
  }
  async function insertPhoto() {
    rememberSelection();
    try {
      const uri = await call("image.pick");
      if (uri) await addImage(typeof uri === "string" ? uri : uri.dataUri);
    } catch (e) {
      toast(messageOf(e, "사진을 가져오지 못했어요."));
    }
  }
  function normalizeUrl(raw) {
    let u = (raw || "").trim();
    if (!u) return "";
    if (/^(https?:|mailto:|tel:)/i.test(u)) return u;
    if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(u)) return `mailto:${u}`;
    if (/^[a-z][a-z0-9+.-]*:/i.test(u)) return "";
    if (/^[^\s/]+\.[^\s/]{2,}/.test(u) || /^localhost/.test(u)) return `https://${u}`;
    return "";
  }
  function openLinkSheet() {
    rememberSelection();
    const existing = inside("a");
    const sel = window.getSelection();
    const hasSel = sel.rangeCount && !sel.getRangeAt(0).collapsed;
    const textIn = h("input", { type: "text", class: "field", placeholder: "예) 홈페이지", value: existing ? existing.textContent : "" });
    const urlIn = h("input", { type: "url", class: "field", placeholder: "https://", value: existing ? existing.getAttribute("href") || "" : "", inputmode: "url", autocapitalize: "off", autocorrect: "off" });
    const err = h("div", { class: "field-error", role: "alert" });
    const apply = (close) => {
      const url = normalizeUrl(urlIn.value);
      if (!url) {
        err.textContent = "주소를 확인해 주세요. 예) https://example.com";
        urlIn.focus();
        return;
      }
      close();
      setTimeout(() => {
        focusEditor();
        if (existing && ed.contains(existing)) {
          const r = document.createRange();
          r.selectNodeContents(existing);
          const s = window.getSelection();
          s.removeAllRanges();
          s.addRange(r);
          document.execCommand("createLink", false, url);
        } else if (hasSel) document.execCommand("createLink", false, url);
        else {
          const label = (textIn.value || "").trim() || url;
          insertHtml(`<a href="${url.replace(/"/g, "&quot;")}">${label.replace(/&/g, "&amp;").replace(/</g, "&lt;")}</a>&nbsp;`);
        }
        markDirty();
      }, 20);
    };
    const body = h(
      "div",
      { class: "form" },
      !hasSel && !existing && h("label", null, h("span", null, "표시할 글자"), textIn),
      h("label", null, h("span", null, "링크 주소"), urlIn),
      err
    );
    urlIn.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        sheet.el.querySelector(".btn.primary").click();
      }
    });
    const sheet = openSheet({ title: existing ? "링크 고치기" : "링크 넣기", body, actions: [{ label: "취소", kind: "secondary", onClick: (c) => c() }, { label: existing ? "바꾸기" : "넣기", kind: "primary", onClick: apply }] });
  }
  function openTableSheet() {
    rememberSelection();
    let rows = 3;
    let cols = 3;
    let header = true;
    const view = h("div", { class: "table-pick" });
    const stepper = (label, get, set, min, max) => {
      const val = h("output", { class: "step-val" }, String(get()));
      const upd = (d) => {
        set(Math.max(min, Math.min(max, get() + d)));
        val.textContent = String(get());
        renderPreview();
      };
      return h("div", { class: "stepper" }, h("span", null, label), h("button", { class: "icon-btn", type: "button", "aria-label": `${label} 줄이기`, onclick: () => upd(-1) }, "−"), val, h("button", { class: "icon-btn", type: "button", "aria-label": `${label} 늘리기`, onclick: () => upd(1) }, "+"));
    };
    const renderPreview = () => {
      view.style.gridTemplateColumns = `repeat(${cols}, 1fr)`;
      view.replaceChildren(...Array.from({ length: rows * cols }, (_, i) => h("span", { class: `cell${header && i < cols ? " head" : ""}` })));
    };
    const hdr = h("input", { type: "checkbox", checked: true, onchange: (e) => {
      header = e.target.checked;
      renderPreview();
    } });
    renderPreview();
    openSheet({
      title: "표 넣기",
      body: h("div", { class: "form" }, stepper("행", () => rows, (v) => {
        rows = v;
      }, 1, 30), stepper("열", () => cols, (v) => {
        cols = v;
      }, 1, 8), h("label", { class: "check" }, hdr, h("span", null, "첫 줄을 제목 줄로")), view),
      actions: [{ label: "취소", kind: "secondary", onClick: (c) => c() }, { label: "표 넣기", kind: "primary", onClick: (c) => {
        c();
        setTimeout(() => {
          const td = (tag) => `<${tag}><br></${tag}>`;
          const html = `<table><tbody>${Array.from({ length: rows }, (_, r) => `<tr>${Array.from({ length: cols }, () => td(header && r === 0 ? "th" : "td")).join("")}</tr>`).join("")}</tbody></table>`;
          focusEditor();
          insertHtml(html);
          const tables = [...ed.querySelectorAll("table")];
          const t = tables.find((x) => !x.dataset.seen && x.rows.length === rows && x.rows[0].cells.length === cols) || tables[tables.length - 1];
          if (t) {
            if (!t.nextElementSibling) t.insertAdjacentHTML("afterend", "<p><br></p>");
            placeCaret(t.rows[0].cells[0]);
          }
          markDirty();
        }, 20);
      } }]
    });
  }
  function placeCaret(el, atEnd = false) {
    const r = document.createRange();
    r.selectNodeContents(el);
    r.collapse(!atEnd);
    const s = window.getSelection();
    s.removeAllRanges();
    s.addRange(r);
  }
  function moveInTable(cell, dir) {
    const table = cell.closest("table");
    const cells = [...table.querySelectorAll("th, td")];
    const i = cells.indexOf(cell) + dir;
    if (i >= 0 && i < cells.length) {
      placeCaret(cells[i]);
      return;
    }
    if (dir > 0) tableOp("rowBelow", 0);
  }
  function tableOp(op, forceCol) {
    const cell = inside("td, th");
    if (!cell) return;
    const table = cell.closest("table");
    const tables = [...ed.querySelectorAll("table")];
    const ti = tables.indexOf(table);
    const r = cell.parentElement.rowIndex;
    const c = cell.cellIndex;
    const clone = table.cloneNode(true);
    const rowsEl = [...clone.rows];
    const newCell = (tag) => {
      const x = document.createElement(tag);
      x.innerHTML = "<br>";
      return x;
    };
    const makeRow = (tag) => {
      const tr = document.createElement("tr");
      for (let i = 0; i < rowsEl[0].cells.length; i++) tr.append(newCell(tag));
      return tr;
    };
    let target = [r, c];
    if (op === "rowAbove") {
      const tr = makeRow("td");
      rowsEl[r].before(tr);
      target = [r, c];
    } else if (op === "rowBelow") {
      const tr = makeRow("td");
      rowsEl[r].after(tr);
      target = [r + 1, forceCol ?? c];
    } else if (op === "colLeft" || op === "colRight") {
      const at = op === "colLeft" ? c : c + 1;
      rowsEl.forEach((tr) => {
        const ref = tr.cells[at] || null;
        const tag = tr.cells[0] && tr.cells[0].tagName === "TH" && tr === rowsEl[0] ? "th" : "td";
        tr.insertBefore(newCell(tag), ref);
      });
      target = [r, at];
    } else if (op === "delRow") {
      if (rowsEl.length <= 1) return tableOp("delTable");
      rowsEl[r].remove();
      target = [Math.min(r, rowsEl.length - 2), c];
    } else if (op === "delCol") {
      if (rowsEl[0].cells.length <= 1) return tableOp("delTable");
      rowsEl.forEach((tr) => tr.cells[c] && tr.cells[c].remove());
      target = [r, Math.min(c, rowsEl[0].cells.length - 2)];
    } else if (op === "delTable") {
      const range2 = document.createRange();
      range2.selectNode(table);
      const s2 = window.getSelection();
      s2.removeAllRanges();
      s2.addRange(range2);
      document.execCommand("insertHTML", false, "<p><br></p>");
      els.ctx.dataset.kind = "";
      updateContextBar();
      markDirty();
      return;
    }
    const range = document.createRange();
    range.selectNode(table);
    const s = window.getSelection();
    s.removeAllRanges();
    s.addRange(range);
    document.execCommand("insertHTML", false, clone.outerHTML);
    const t = [...ed.querySelectorAll("table")][ti];
    if (t && t.rows[target[0]] && t.rows[target[0]].cells[target[1]]) placeCaret(t.rows[target[0]].cells[target[1]]);
    els.ctx.dataset.kind = "";
    updateContextBar();
    markDirty();
  }
  function refreshToc(force = false) {
    if (!ed) return;
    const heads = [...ed.querySelectorAll("h1, h2, h3")];
    heads.forEach((hd, i) => {
      hd.id = `sd-h-${i}`;
    });
    const entries = heads.map((hd, i) => ({ level: Number(hd.tagName[1]), text: hd.textContent.trim(), index: i }));
    const sig = JSON.stringify(entries);
    if (sig === lastTocSig && !force) return;
    lastTocSig = sig;
    const holder = document.createElement("div");
    holder.innerHTML = tocHtml(entries);
    ed.querySelectorAll("nav.toc").forEach((n) => {
      n.innerHTML = holder.firstChild.innerHTML;
    });
    renderOutline(entries);
  }
  function renderOutline(entries) {
    if (!els.outline) return;
    const hasToc = !!ed.querySelector("nav.toc");
    els.outline.replaceChildren(
      h("div", { class: "outline-head" }, h("h2", null, "목차"), h("button", { class: "icon-btn", "aria-label": "목차 닫기", onclick: () => toggleOutline(false) }, icon("close"))),
      entries.length ? h("ol", { class: "outline-list" }, entries.map((e) => h(
        "li",
        { class: `lv${e.level}` },
        h("button", { onclick: () => {
          const t = ed.querySelector(`[id="sd-h-${e.index}"]`);
          if (t) {
            t.scrollIntoView({ behavior: "smooth", block: "start" });
            if (!isWide()) toggleOutline(false);
          }
        } }, e.text || "(제목 없음)")
      ))) : h("p", { class: "outline-empty" }, "“제목 1·2·3” 스타일을 쓴 글이 여기에 모여요. 글 제목을 정하면 목차가 자동으로 만들어져요."),
      h(
        "div",
        { class: "outline-actions" },
        h("button", { class: "btn secondary small", onclick: insertToc }, hasToc ? "문서 안 목차 새로고침" : "문서에 목차 넣기"),
        hasToc && h("button", { class: "btn danger small", onclick: removeToc }, "문서 안 목차 지우기")
      )
    );
  }
  function insertToc() {
    if (ed.querySelector("nav.toc")) {
      refreshToc(true);
      ed.querySelector("nav.toc").scrollIntoView({ behavior: "smooth", block: "center" });
      toast("목차를 새로 만들었어요");
      return;
    }
    const heads = [...ed.querySelectorAll("h1, h2, h3")];
    if (!heads.length) {
      toast("먼저 “제목 1·2·3” 스타일로 제목을 만들어 주세요", { ms: 3600 });
      return;
    }
    const entries = heads.map((hd, i) => ({ level: Number(hd.tagName[1]), text: hd.textContent.trim(), index: i }));
    const nav = tocHtml(entries);
    const first = ed.firstElementChild;
    if (first && /^H[1-3]$/.test(first.tagName)) {
      first.insertAdjacentHTML("afterend", nav);
      markDirty();
    } else {
      insertHtml(`${nav}<p><br></p>`);
    }
    lastTocSig = "";
    refreshToc(true);
    markDirty();
    toast("목차를 넣었어요. 제목을 고치면 자동으로 바뀌어요");
  }
  function removeToc() {
    ed.querySelectorAll("nav.toc").forEach((n) => n.remove());
    lastTocSig = "";
    refreshToc(true);
    markDirty();
  }
  function toggleOutline(force) {
    S.outlineOpen = force === void 0 ? !S.outlineOpen : force;
    applyPanels();
  }
  function applyPanels() {
    document.body.classList.toggle("outline-open", S.outlineOpen);
    document.body.classList.toggle("find-open", S.findOpen);
    const b = document.getElementById("b-toc");
    if (b) {
      b.classList.toggle("on", S.outlineOpen);
      b.setAttribute("aria-pressed", String(S.outlineOpen));
    }
    if (els.find) els.find.hidden = !S.findOpen;
  }
  function updateCounts() {
    if (!els.counts || !ed) return;
    const { text } = collectText(ed);
    const c = countText(text);
    const sel = window.getSelection();
    const selText = sel && sel.rangeCount && !sel.isCollapsed && ed.contains(sel.anchorNode) ? sel.toString() : "";
    const sc = selText ? countText(selText) : null;
    els.counts.textContent = `글자 ${c.chars.toLocaleString("ko-KR")}자 (공백 제외 ${c.charsNoSpace.toLocaleString("ko-KR")}) · 단어 ${c.words.toLocaleString("ko-KR")}개${sc ? ` · 선택 ${sc.chars.toLocaleString("ko-KR")}자 / ${sc.words.toLocaleString("ko-KR")}단어` : ""}`;
  }
  document.addEventListener("selectionchange", () => {
    if (S.view === "editor" && ed) {
      rememberSelection();
      updateToolbarState();
      debouncedCounts();
    }
  });
  function refreshPlaceholders() {
    if (!highlightsSupported() || !ed) return;
    const { text, segs } = collectText(ed);
    const ranges = [];
    PLACEHOLDER_RE.lastIndex = 0;
    let m;
    while ((m = PLACEHOLDER_RE.exec(text)) && ranges.length < 200) {
      const r = rangeFor(segs, m.index, m.index + m[0].length);
      if (r) ranges.push(r);
    }
    setHighlight("sd-ph", ranges);
  }
  var F = { matches: [], index: -1, segs: [], ranges: [] };
  function buildFindBar() {
    F.q = h("input", {
      type: "search",
      class: "field",
      placeholder: "찾을 말",
      "aria-label": "찾을 말",
      autocapitalize: "off",
      autocorrect: "off",
      oninput: () => runFind(true),
      onkeydown: (e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          stepFind(e.shiftKey ? -1 : 1);
        } else if (e.key === "Escape") toggleFind(false);
      }
    });
    F.r = h("input", { type: "text", class: "field", placeholder: "바꿀 말", "aria-label": "바꿀 말", autocapitalize: "off", autocorrect: "off", onkeydown: (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        replaceCurrent();
      } else if (e.key === "Escape") toggleFind(false);
    } });
    F.count = h("span", { class: "find-count", role: "status" }, "");
    F.case = h("input", { type: "checkbox", onchange: () => runFind(true) });
    F.word = h("input", { type: "checkbox", onchange: () => runFind(true) });
    return h(
      "div",
      { class: "findbar", hidden: true },
      h(
        "div",
        { class: "find-row" },
        F.q,
        F.count,
        h("button", { class: "icon-btn", type: "button", "aria-label": "이전 결과", title: "이전", onclick: () => stepFind(-1) }, icon("up")),
        h("button", { class: "icon-btn", type: "button", "aria-label": "다음 결과", title: "다음", onclick: () => stepFind(1) }, icon("down")),
        h("button", { class: "icon-btn", type: "button", "aria-label": "찾기 닫기", title: "닫기", onclick: () => toggleFind(false) }, icon("close"))
      ),
      h("div", { class: "find-row" }, F.r, h("button", { class: "btn secondary small", type: "button", onclick: replaceCurrent }, "바꾸기"), h("button", { class: "btn secondary small", type: "button", onclick: replaceEverything }, "모두 바꾸기")),
      h("div", { class: "find-opts" }, h("label", { class: "check" }, F.case, h("span", null, "대소문자 구분")), h("label", { class: "check" }, F.word, h("span", null, "단어 단위로")))
    );
  }
  var debouncedFind = debounce(() => runFind(false), 300);
  function toggleFind(open, focusReplace = false) {
    S.findOpen = open === void 0 ? !S.findOpen : open;
    applyPanels();
    if (S.findOpen) {
      const sel = window.getSelection();
      if (sel && sel.rangeCount && !sel.isCollapsed && ed.contains(sel.anchorNode) && sel.toString().length < 80 && !sel.toString().includes("\n")) F.q.value = sel.toString();
      (focusReplace ? F.r : F.q).focus();
      F.q.select && !focusReplace && F.q.select();
      runFind(true);
    } else {
      setHighlight("sd-find", []);
      setHighlight("sd-find-current", []);
      F.matches = [];
      focusEditor();
    }
  }
  function runFind(jump) {
    if (!ed) return;
    const { text, segs } = collectText(ed);
    F.segs = segs;
    F.matches = findAll(text, F.q.value, { matchCase: F.case.checked, wholeWord: F.word.checked });
    F.ranges = F.matches.map((m) => rangeFor(segs, m.index, m.index + m.length));
    if (jump || F.index >= F.matches.length) F.index = F.matches.length ? 0 : -1;
    paintFind(jump);
  }
  function paintFind(scroll) {
    setHighlight("sd-find", F.ranges.filter(Boolean));
    const cur = F.index >= 0 ? F.ranges[F.index] : null;
    setHighlight("sd-find-current", cur ? [cur] : []);
    F.count.textContent = !F.q.value ? "" : F.matches.length ? `${F.index + 1} / ${F.matches.length}` : "결과 없음";
    if (cur && scroll) {
      const rect = cur.getBoundingClientRect();
      const box = els.scroller.getBoundingClientRect();
      if (rect.top < box.top + 20 || rect.bottom > box.bottom - 20) els.scroller.scrollTop += rect.top - box.top - box.height / 3;
    }
  }
  function stepFind(d) {
    if (!F.matches.length) {
      runFind(true);
      return;
    }
    F.index = (F.index + d + F.matches.length) % F.matches.length;
    paintFind(true);
  }
  function replaceRange(range, text) {
    ed.focus({ preventScroll: true });
    const s = window.getSelection();
    s.removeAllRanges();
    s.addRange(range);
    document.execCommand("insertText", false, text);
  }
  function replaceCurrent() {
    if (!F.matches.length) {
      runFind(true);
      return;
    }
    const r = F.ranges[F.index];
    if (!r) return;
    const keep = F.index;
    replaceRange(r, F.r.value);
    runFind(false);
    F.index = Math.min(keep, F.matches.length - 1);
    paintFind(true);
  }
  function replaceEverything() {
    if (!F.matches.length) {
      runFind(true);
    }
    const ranges = F.ranges.filter(Boolean);
    if (!ranges.length) {
      toast("바꿀 내용이 없어요");
      return;
    }
    const n = ranges.length;
    const rep = F.r.value;
    for (let i = ranges.length - 1; i >= 0; i--) replaceRange(ranges[i], rep);
    runFind(true);
    toast(`${n}곳을 바꿨어요`);
  }
  function openExport() {
    rememberSelection();
    const ios = S.info.platform === "ios";
    const cards = EXPORT_FORMATS.map((f) => h(
      "button",
      { class: "fmt-card", onclick: () => {
        sheet.close();
        exportAs(f);
      } },
      h("span", { class: "fmt-ext" }, `.${f.ext}`),
      h("span", { class: "fmt-main" }, h("strong", null, f.label), h("small", null, f.hint))
    ));
    const sheet = openSheet({
      title: "내보내기",
      wide: true,
      body: h(
        "div",
        null,
        h("p", { class: "sheet-text" }, "워터마크·광고·로그인 없이 그대로 저장돼요. 파일은 이 기기 안에서만 만들어져요."),
        h("div", { class: "fmt-list" }, cards),
        h("p", { class: "hint" }, ios ? "만든 뒤 나오는 공유 창에서 “파일에 저장”이나 AirDrop·메일을 고르세요." : "저장할 위치를 고르는 창이 열려요.")
      )
    });
  }
  function exportAs(fmt) {
    return exportFile(fmt, async () => {
      await saveNow().catch(() => {
      });
      return { html: currentHtml(), title: (els.title.value || "").trim() || DEFAULT_TITLE };
    });
  }
  async function exportFile(fmt, getContent) {
    if (S.busy) return false;
    S.busy = true;
    const progress = openSheet({ title: `${fmt.label} 만드는 중…`, dismissable: false, body: h("div", { class: "progress" }, h("div", { class: "spinner" }), h("p", { class: "sheet-text" }, fmt.id === "pdf" ? "글꼴을 넣는 중이라 몇 초 걸릴 수 있어요." : "잠시만 기다려 주세요.")) });
    try {
      const { title, html } = await getContent();
      await new Promise((r) => setTimeout(r, 30));
      const res = await call("file.export", { format: fmt.id, title, html });
      progress.close();
      if (res && res.saved === false) return false;
      const actions = [{ label: "확인", kind: "primary", onClick: (c) => c() }];
      if (res && res.path && S.info.canReveal) actions.unshift({ label: "폴더에서 보기", kind: "secondary", onClick: async (c) => {
        c();
        try {
          await call("file.reveal", { path: res.path });
        } catch {
        }
      } });
      if (S.info.platform === "ios") toast(`${res.fileName} 파일을 만들었어요`);
      else openSheet({ title: "저장했어요", body: h("div", null, h("p", { class: "sheet-text" }, h("strong", null, res.fileName), ` · ${formatSize(res.size || 0)}`), res.path && h("p", { class: "hint path" }, res.path)), actions });
      return true;
    } catch (e) {
      progress.close();
      await messageSheet({ title: `${fmt.label}로 저장하지 못했어요`, message: messageOf(e) });
      return false;
    } finally {
      S.busy = false;
    }
  }
  async function openHistory() {
    rememberSelection();
    try {
      await saveNow();
    } catch {
    }
    let selected = 0;
    const list = h("ul", { class: "ver-list" });
    const preview = h("div", { class: "ver-preview page" });
    const info = h("div", { class: "ver-info" });
    const restoreBtn = h("button", { class: "btn primary", onclick: () => restoreVersion(S.versions[selected], sheet) }, "이 버전으로 되돌리기");
    const render = () => {
      list.replaceChildren(...S.versions.map((v2, i) => h("li", null, h(
        "button",
        { class: `ver-row${i === selected ? " on" : ""}`, onclick: () => {
          selected = i;
          render();
        } },
        h("span", { class: "ver-time" }, formatWhen(v2.t)),
        h("span", { class: "ver-kind" }, kindLabel(v2)),
        h("span", { class: "ver-chg" }, changeLabel(S.versions, i))
      ))));
      const v = S.versions[selected];
      preview.innerHTML = v ? v.html.replace(/<nav class="toc"[\s\S]*?<\/nav>/g, "") : "";
      info.textContent = v ? `${formatWhen(v.t)} · ${kindLabel(v)} · ${v.chars.toLocaleString("ko-KR")}자${selected === 0 ? " (가장 최근)" : ""}` : "";
      restoreBtn.disabled = !v || selected === 0 && v.html === S.lastHtml;
    };
    const saveBtn = h("button", { class: "btn secondary", onclick: async () => {
      try {
        await saveNow({ snapshot: true, kind: "manual", label: "직접 저장" });
        selected = 0;
        render();
        toast("지금 상태를 기록해 뒀어요");
      } catch {
      }
    } }, "지금 상태 기록해 두기");
    const sheet = openSheet({
      title: "버전 기록",
      wide: true,
      body: h(
        "div",
        { class: "ver" },
        h("p", { class: "sheet-text" }, "자동으로 쌓이는 기록이에요. 옛 버전을 눌러 미리 보고, 마음에 들면 되돌리세요. 되돌려도 지금 내용은 기록에 남아요."),
        h("div", { class: "ver-cols" }, list, h("div", { class: "ver-right" }, info, preview)),
        h("div", { class: "ver-actions" }, saveBtn, restoreBtn)
      )
    });
    render();
  }
  async function restoreVersion(v, sheet) {
    if (!v) return;
    const ok = await confirmSheet({ title: "이 버전으로 되돌릴까요?", message: `${formatWhen(v.t)} (${kindLabel(v)}) 상태로 바꿔요. 지금 내용은 “되돌리기 직전” 기록으로 남기 때문에 언제든 다시 돌아올 수 있어요.`, confirmLabel: "되돌리기" });
    if (!ok) return;
    try {
      await saveNow({ snapshot: true, kind: "restore", label: "되돌리기 직전" });
      sheet.close();
      setContent(v.html);
      S.lastHtml = "";
      await saveNow();
      updateCounts();
      refreshPlaceholders();
      ed.focus();
      toast("되돌렸어요");
    } catch (e) {
      toast(messageOf(e));
    }
  }
  (async function boot() {
    try {
      S.info = await call("app.info") || S.info;
    } catch {
    }
    document.documentElement.dataset.platform = S.info.platform;
    await renderHome();
    window.__sketchdoc = { state: S, openDocument, renderHome };
  })();
})();
