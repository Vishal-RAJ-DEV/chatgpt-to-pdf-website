import { parse } from "acorn";
import type { ContentBlock } from "@/lib/conversation/content";
import { safeLinkHref, safeSourceUrl } from "@/lib/conversation/urls";
import { safeCssColor } from "@/lib/conversation/urls";
import { serializeSafeSvg } from "@/lib/extractors/chatgpt-media";
import { attr, children, descendants, parseHtmlTree, tag } from "@/lib/extractors/html-tree";
import { parseSemanticBlocks, semanticBlocksToPlainText } from "@/lib/extractors/semantic-html-parser";
import { parseRichMarkdown } from "./markdown";

type Obj = Record<string, unknown>;
type Ui = string | number | boolean | null | undefined | Element | Ui[] | Data;
interface Element { name: string; props: Obj; children: Ui[] }
interface Data { data: Record<string,Ui> }
const obj = (v: unknown): Obj => v !== null && typeof v === "object" && !Array.isArray(v) ? v as Obj : {};
const str = (v: unknown): string => typeof v === "string" ? v : "";
const escape = (v: unknown): string => String(v ?? "").replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;");
// Use the same computed color format as the extension's DOM capture.
// Keep uncolored borders theme-aware instead of inventing a source color.
const colors: Record<string, string> = {
  secondary: "rgb(115, 115, 115)", tertiary: "rgb(136, 136, 136)",
  success: "rgb(21, 128, 61)", danger: "rgb(185, 28, 28)", warning: "rgb(161, 98, 7)",
  primary: "rgb(23, 23, 23)", "surface-secondary": "rgb(36, 36, 36)",
  "surface-tertiary": "rgb(48, 48, 48)",
};

/** Read a narrowly defined data-shaped render tree from ChatGPT metadata.
 * Acorn parses syntax only. No functions, callbacks, scripts, or constructors
 * from a conversation are executed. Unsupported expressions use Markdown.
 */
function staticTree(code: string, constants: Obj): Ui {
  if (code.length > 1_000_000) throw Error("UI metadata exceeds its size limit.");
  const ast = parse(code, { ecmaVersion: "latest" });
  let budget = 30_000;
  const env = new Map<string,Ui>();
  function dataValue(value:unknown,depth:number):Ui {
    if(--budget<0||depth>100)throw Error("Static data is too complex.");
    if(value===null||value===undefined||["string","number","boolean"].includes(typeof value))return value as Ui;
    if(Array.isArray(value))return value.map(v=>dataValue(v,depth+1));
    const data:Record<string,Ui>=Object.create(null);
    for(const [key,item]of Object.entries(obj(value)))if(!["__proto__","constructor","prototype"].includes(key))data[key]=dataValue(item,depth+1);
    return {data};
  }
  function property(value:Ui,key:string):Ui {
    if(["__proto__","constructor","prototype"].includes(key))throw Error("Unsafe property.");
    if((Array.isArray(value)||typeof value==="string")&&key==="length")return value.length;
    if(Array.isArray(value)&&/^\d+$/.test(key))return value[Number(key)];
    if(value&&typeof value==="object"&&!Array.isArray(value)&&"data"in value)return Object.hasOwn(value.data,key)?value.data[key]:undefined;
    return undefined;
  }
  function callback(fn:unknown,values:Ui[],depth:number):Ui {
    const n=obj(fn);
    if(n.type!=="ArrowFunctionExpression"&&n.type!=="FunctionExpression")throw Error("Unsupported data callback.");
    const previous=new Map(env);
    try {
      for(const [index,param]of (n.params as unknown[]).entries()){
        if(obj(param).type!=="Identifier")throw Error("Unsupported data binding.");
        env.set(str(obj(param).name),values[index]);
      }
      return read(n,depth+1);
    }finally{env.clear();for(const [key,v]of previous)env.set(key,v);}
  }
  function member(node: unknown, owner: string, property: string) {
    const n=obj(node);
    return n.type === "MemberExpression" && obj(n.object).name === owner && obj(n.property).name === property && !n.computed;
  }
  function properties(node: unknown, depth: number): Obj {
    const n=obj(node), result:Obj=Object.create(null);
    if(n.type!=="ObjectExpression")return result;
    for(const entry of n.properties as unknown[]){
      const p=obj(entry), key=str(obj(p.key).name)||str(obj(p.key).value);
      if(p.type!=="Property"||p.computed||!key||key.startsWith("on")||["style","dangerouslySetInnerHTML","__proto__","constructor","prototype"].includes(key))continue;
      try { result[key]=read(p.value,depth+1); } catch { /* Dynamic properties have no static state. */ }
    }
    return result;
  }
  function read(value: unknown, depth=0): Ui {
    if(--budget<0||depth>100)throw Error("UI metadata is too complex.");
    const n=obj(value);
    if(n.type==="Literal" && ["string","number","boolean"].includes(typeof n.value)) return n.value as string|number|boolean;
    if(n.type==="Literal" && n.value===null)return null;
    if(n.type==="Identifier" && n.name==="undefined")return undefined;
    if(n.type==="Identifier" && env.has(str(n.name)))return env.get(str(n.name))!;
    if(n.type==="MemberExpression" && obj(n.object).name==="__dilConstants" && n.computed){
      const key=read(n.property,depth+1);
      const v=Object.hasOwn(constants,String(key))?constants[String(key)]:null;
      return dataValue(v,depth+1);
    }
    if(n.type==="ObjectExpression"){
      const data:Record<string,Ui>=Object.create(null);
      for(const item of n.properties as unknown[]){
        const p=obj(item),key=str(obj(p.key).name)||str(obj(p.key).value);
        if(p.type!=="Property"||p.computed||p.kind!=="init"||["__proto__","constructor","prototype"].includes(key))throw Error("Unsupported data object.");
        data[key]=read(p.value,depth+1);
      }
      return {data};
    }
    if(n.type==="MemberExpression")return property(read(n.object,depth+1),String(n.computed?read(n.property,depth+1):obj(n.property).name));
    if(n.type==="ConditionalExpression")return read(read(n.test,depth+1)?n.consequent:n.alternate,depth+1);
    if(n.type==="LogicalExpression"){
      const left=read(n.left,depth+1);
      if(n.operator==="&&")return left?read(n.right,depth+1):left;
      if(n.operator==="||")return left||read(n.right,depth+1);
      if(n.operator==="??")return left??read(n.right,depth+1);
    }
    if(n.type==="UnaryExpression"){
      const value=read(n.argument,depth+1);
      if(n.operator==="!")return !value;
      if(typeof value==="number"&&n.operator==="-")return -value;
    }
    if(n.type==="BinaryExpression"){
      const a=read(n.left,depth+1),b=read(n.right,depth+1);
      switch(n.operator){
        case "===":return a===b;case "!==":return a!==b;
        case "==":return a===b||(a==null&&b==null);
        case "!=":return !(a===b||(a==null&&b==null));
        case "+":if(typeof a==="string"||typeof b==="string")return String(a??"")+String(b??"");break;
      }
      if(typeof a==="number"&&typeof b==="number"){
        switch(n.operator){case "+":return a+b;case "-":return a-b;case "*":return a*b;case "/":return b?a/b:0;case "%":return b?a%b:0;case "<":return a<b;case ">":return a>b;case "<=":return a<=b;case ">=":return a>=b;}
      }
    }
    if(n.type==="TemplateLiteral"){
      const expressions=n.expressions as unknown[];
      return (n.quasis as unknown[]).map((q,i)=>str(obj(obj(q).value).cooked)+(i<expressions.length?String(read(expressions[i],depth+1)??""):"")).join("");
    }
    if(n.type==="ArrayExpression")return (n.elements as unknown[]).map(v=>read(v,depth+1));
    if(n.type==="ArrowFunctionExpression"||n.type==="FunctionExpression"){
      const body=obj(n.body);
      if(body.type!=="BlockStatement")return read(body,depth+1);
      for(const statement of body.body as unknown[]){
        const s=obj(statement);
        if(s.type==="VariableDeclaration")for(const declaration of s.declarations as unknown[]){
          const d=obj(declaration), id=obj(d.id), init=obj(d.init);
          try {
            if(id.type==="Identifier")env.set(str(id.name),read(init,depth+1));
            else if(id.type==="ArrayPattern"&&member(init.callee,"DIL","useState")){
              const first=obj((id.elements as unknown[])[0]);
              env.set(str(first.name),read((init.arguments as unknown[])[0],depth+1));
            }
          }catch{/* Ignore application logic and hooks. */}
        }
        if(s.type==="ReturnStatement")return read(s.argument,depth+1);
      }
      return null;
    }
    if(n.type==="CallExpression"){
      const args=n.arguments as unknown[];
      const callee=obj(n.callee);
      if(member(n.callee,"DIL","render"))return read(args[0],depth+1);
      if(obj(n.callee).name==="__dilSafe")return read(args[0],depth+1);
      if(member(n.callee,"Math","round")){const number=read(args[0],depth+1);if(typeof number==="number")return Math.round(number);}
      if(callee.type==="Identifier"&&callee.name==="String")return String(read(args[0],depth+1)??"");
      if(member(n.callee,"Object","keys")){const value=read(args[0],depth+1);if(value&&typeof value==="object"&&"data"in value)return Object.keys(value.data);}
      if(callee.type==="MemberExpression"&&!callee.computed&&["map","filter"].includes(str(obj(callee.property).name))){
        const values=read(callee.object,depth+1);
        if(!Array.isArray(values)||values.length>2000)throw Error("Unsupported data list.");
        if(obj(callee.property).name==="map")return values.map((v,i)=>callback(args[0],[v,i],depth+1));
        return values.filter((v,i)=>obj(args[0]).name==="Boolean"?Boolean(v):Boolean(callback(args[0],[v,i],depth+1)));
      }
      if(member(n.callee,"__dil","jsx")){
        const first=obj(args[0]);
        if(first.type==="ArrowFunctionExpression"||first.type==="FunctionExpression")return read(first,depth+1);
        const name=member(first,"__dil","Fragment")?"fragment":first.type==="Identifier"?str(first.name):str(first.value);
        if(!name)throw Error("Unsupported UI component.");
        return {name,props:properties(args[1],depth+1),children:args.slice(2).map(a=>read(a,depth+1))};
      }
    }
    throw Error("Unsupported UI expression: "+str(n.type)+" "+str(n.name));
  }
  for(const statement of ast.body){
    const s=obj(statement), expression=obj(s.expression);
    if(s.type==="ExpressionStatement"&&member(expression.callee,"DIL","render"))return read(expression);
  }
  throw Error("No declarative UI tree found.");
}

function imageFigure(image: Obj, state: Obj, props: Obj): string {
  const candidates = [image.content_url, image.original_content_url, image.thumbnail_url]
    .map(value => safeSourceUrl(str(value))).filter((url): url is string => Boolean(url));
  const [url, ...alternates] = new Set(candidates);
  const fallback = alternates.map((src, i) => ` data-alternate-${i}="${escape(src)}"`).join("");
  if (!url) return `<p>[Image unavailable: ${escape(props.query || "illustration")}]</p>`;
  const size = obj(image.content_size);
  const pixels = (value: unknown) => {
    const n = typeof value === "number" ? value : /^(\d+(?:\.\d+)?)px$/.exec(str(value))?.[1];
    return Number(n) > 0 && Number(n) < 20_000 ? Number(n) : undefined;
  };
  const width = pixels(size.width), height = pixels(size.height);
  const maxWidth = pixels(props.maxWidth) ?? pixels(state.frame_max_width);
  const maxHeight = pixels(props.maxHeight) ?? pixels(state.max_height);
  const scale = Math.min(1, width && maxWidth ? maxWidth / width : 1,
    height && maxHeight ? maxHeight / height : 1);
  const displayWidth = width ? Math.max(1, Math.round(width * scale)) : maxWidth;
  const attribution = image.show_url === false ? null : safeSourceUrl(str(image.url));
  const caption = attribution
    ? `<figcaption><a href="${escape(attribution)}">${escape(new URL(attribution).hostname.replace(/^www\./, ""))}</a></figcaption>`
    : "";
  const dimensions = displayWidth ? ` width="${displayWidth}"` : "";
  const alt = escape(image.title || props.query || "Conversation illustration");
  return `<figure><img src="${escape(url)}"${fallback} alt="${alt}"${dimensions}>${caption}</figure>`;
}

function staticHtml(tree: Ui, metadata: Obj, warnings: string[], originalSource: string): string {
  let count=0;
  let widgetIndex=0;
  const results = obj(obj(obj(obj(metadata.model_dil_v2).appData).opGenui).componentResults);
  const componentState = (id: unknown) => obj(obj(results[str(id)]).state);
  const codeWidgets=(Array.isArray(metadata.genui_components)?metadata.genui_components:[])
    .map(obj).filter(c=>c.type==="code_block"&&Number.isInteger(c.start_index)&&Number.isInteger(c.end_index)&&Number(c.start_index)>=0&&Number(c.end_index)<=originalSource.length)
    .map(c=>originalSource.slice(Number(c.start_index),Number(c.end_index)));
  function svgMarkup(value:Ui):string {
    if(!value||typeof value!=="object"||Array.isArray(value)||"data"in value)return typeof value==="string"?escape(value):"";
    if (!/^(svg|g|rect|path|line|circle|ellipse|polyline|polygon|text|tspan|defs|marker|linearGradient|radialGradient|stop|clipPath|mask|pattern|symbol|use)$/.test(value.name)) return "";
    // Convert JSX presentation props before passing through the SVG allowlist.
    const attrs = Object.entries(value.props).flatMap(([key, v]) => {
      if (!/^[a-zA-Z][a-zA-Z0-9-]*$/.test(key) || (typeof v !== "string" && typeof v !== "number")) return [];
      const name = /^(stroke|fill|font|text|stop|dominant|letter)[A-Z]|^marker(Start|Mid|End)$|^clipPath$/.test(key)
        ? key.replace(/[A-Z]/g, letter => "-" + letter.toLowerCase()) : key;
      return [` ${name}="${escape(v)}"`];
    }).join("");
    return `<${value.name}${attrs}>${value.children.map(svgMarkup).join("")}</${value.name}>`;
  }
  function render(value: Ui, selected?: string): string {
    if(++count>30_000)throw Error("UI tree is too large.");
    if(value==null||typeof value==="boolean")return "";
    if(typeof value==="string"||typeof value==="number")return escape(value);
    if(Array.isArray(value))return value.map(v=>render(v,selected)).join("");
    if("data"in value)throw Error("A data object cannot be printed as a component.");
    const {name,props:p,children:c}=value;
    const inner=()=>c.map(v=>render(v,selected)).join("");
    switch(name){
      case "fragment": return inner();
      case "text":case "caption": {
        const color = colors[str(p.color)] ?? (safeCssColor(str(p.color)) ? str(p.color) : undefined);
        const name=p.inline===true?"span":"p";
        return `<${name}${color?` style="color:${color}"`:""}>${inner()}</${name}>`;
      }
      case "math":return p.block===true?`<div data-tex="${escape(p.value)}"></div>`:`<span data-tex="${escape(p.value)}"></span>`;
      case "svg": {
        const doc=parseHtmlTree(svgMarkup(value)),svg=descendants(doc,n=>tag(n)==="svg")[0];
        const viewBox=(svg?attr(svg,"viewBox"):"")?.split(/\s+/).map(Number)??[];
        const rects=svg?children(svg).filter(n=>tag(n)==="rect"):[];
        if(viewBox.length===4&&viewBox[3]>0&&viewBox[3]<=24&&rects.length===2){
          const total=Number(attr(rects[0],"width")),fill=Number(attr(rects[1],"width"));
          if(total>0&&fill>=0&&fill<=total)return `<progress value="${Math.round(fill/total*100)}" max="100" aria-label="Chapter progress"></progress>`;
        }
        const safe=svg&&serializeSafeSvg(svg);
        return safe??"";
      }
      case "__chatgptClientDefinedWidget": {
        const widget=obj(obj(obj(metadata.model_dil_v2).clientDefinedWidgets)[str(p.invocationId)]);
        const index=typeof widget.refIndex==="number"?widget.refIndex:widgetIndex++;
        const refs = metadata.publicReferences;
        const ref = Array.isArray(refs) ? obj(obj(refs[index]).data) : {};
        const snippet = obj(ref.data);
        if (ref.category === "code_block" && typeof snippet.content === "string") {
          const language = str(snippet.language).replace(/[^\w+-]/g, "");
          return `<pre><code class="language-${language}">${escape(snippet.content)}</code></pre>`;
        }
        const source=codeWidgets[index];
        if(!source)throw Error("The diagram widget's source was not supplied.");
        const trimmed=source.trim();
        const opening=/^<CodeBlock\b[^>]*>/i.exec(trimmed);
        if(opening&&/<\/CodeBlock>$/i.test(trimmed)){
          const doc=parseHtmlTree(opening[0]+"</CodeBlock>"),node=descendants(doc,n=>tag(n)==="codeblock")[0];
          const language=(attr(node,"language")||"").replace(/[^\w+-]/g,"");
          const code=trimmed.slice(opening[0].length,trimmed.toLowerCase().lastIndexOf("</codeblock>")).replace(/^\r?\n/,"").replace(/\r?\n[ \t]*$/,"");
          return `<pre><code class="language-${escape(language)}">${escape(code)}</code></pre>`;
        }
        const block=parseRichMarkdown(source).blocks.find(b=>b.type==="code");
        if(!block||block.type!=="code")throw Error("The diagram widget has no readable source.");
        return `<pre><code class="language-${escape(block.language||"")}">${escape(block.code)}</code></pre>`;
      }
      case "badge":return `<span>${inner()}</span>`;
      case "grid":return `<div style="display:grid;grid-template-columns:repeat(${Math.min(4,Math.max(1,Number(p.columns)||1))},1fr)">${inner()}</div>`;
      case "grid-item":return `<div>${inner()}</div>`;
      case "bold":return `<strong>${inner()}</strong>`;
      case "italic":return `<em>${inner()}</em>`;
      case "strikethrough":return `<del>${inner()}</del>`;
      case "code":return `<code>${inner()}</code>`;
      case "code-block":return `<pre><code class="language-${escape(str(p.language).replace(/[^\w+-]/g,""))}">${inner()}</code></pre>`;
      case "title": {
        const level = p.size === "xl" ? 1 : p.size === "lg" ? 2 : 3;
        const color = colors[str(p.color)];
        return `<h${level}${color ? ` style="color:${color}"` : ""}>${inner()}</h${level}>`;
      }
      case "divider":return "<hr>";
      case "list": {
        const items = inner();
        return !items ? "" : p.marker === "number" ? `<ol>${items}</ol>` : `<ul>${items}</ul>`;
      }
      case "list-item": {
        const label = inner();
        return label ? `<li>${label}</li>` : "";
      }
      case "table":return `<table>${inner()}</table>`;
      case "table-row":return `<tr>${inner()}</tr>`;
      case "table-cell":return p.header?`<th>${inner()}</th>`:`<td>${inner()}</td>`;
      case "quote":case "blockquote":return `<blockquote>${inner()}</blockquote>`;
      case "Link":case "link": {
        const url=safeLinkHref(str(p.url)||str(p.href));
        const label=inner()||escape(p.title||p.url||p.href);
        return url?`<a href="${escape(url)}">${label}</a>`:label;
      }
      case "FileCite": {
        // Public shares often mask the attachment. Never print private file IDs.
        const file = componentState(p.__resolutionId);
        const label = str(file.file_name);
        return label ? `<small> ${escape(label)}</small>` : inner();
      }
      case "MemoryCite":return "";
      case "Cite": {
        // Never print internal turn IDs. Keep actual citation URLs when supplied.
        const refs=new Set(Array.isArray(p.refs)?p.refs.map(String):p.ref?[String(p.ref)]:[]);
        const groups=Array.isArray(metadata.search_result_groups)?metadata.search_result_groups:[];
        const citations=groups.slice(0,100).flatMap(g=>Array.isArray(obj(g).entries)?(obj(g).entries as unknown[]).slice(0,200):[]);
        const links=citations.flatMap(v=>{
          const citation=obj(v), ref=obj(citation.ref_id), id=`turn${ref.turn_index}${ref.ref_type}${ref.ref_index}`;
          const url=safeSourceUrl(str(citation.url));
          return refs.has(id)&&url?[`<a href="${escape(url)}">${escape(citation.title||new URL(url).hostname)}</a>`]:[];
        });
        return links.length?` (${links.slice(0,10).join("; ")})`:"";
      }
      case "icon": {
        const arrow:Record<string,string>={"arrow-down":"↓","arrow-up":"↑","arrow-right":"→","arrow-left":"←","arrow-down-up":"↕","arrow-up-down":"↕","arrow-left-right":"↔"};
        return arrow[str(p.name)]?`<span>${arrow[str(p.name)]}</span>`:"";
      }
      case "pressable": {
        const label = inner();
        const references = metadata.publicReferences;
        if (Array.isArray(references) && references.some(ref => obj(ref).type === "followup_a"
          && escape(obj(ref).alt) === label.replace(/<[^>]+>/g, ""))) return "";
        return label;
      }
      case "box":case "row":case "column":case "col": {
        // Omit the entire suggested-action footer, including its divider.
        if (name === "col" && c.length === 3 && c[0] && typeof c[0] === "object" && "name" in c[0]
          && c[0].name === "divider" && c[2] && typeof c[2] === "object" && "name" in c[2]
          && c[2].name === "list" && render(c[2]) === "") return "";
        const content=inner();
        if(!content){
          if(/^\d+(?:\.\d+)?%$/.test(str(p.width))&&/^\d+(?:\.\d+)?px$/.test(str(p.height))&&Number(str(p.height).slice(0,-2))<=24){
            return `<progress value="${Math.min(100,Number(str(p.width).slice(0,-1)))}" max="100" aria-label="Relative contribution"></progress>`;
          }
          return "";
        }
        const styles:string[]=[];
        if(name==="row")styles.push("display:flex");
        if(p.border)styles.push("border-width:1px");
        const bg=colors[str(p.background)]||(safeCssColor(str(p.background))?str(p.background):undefined);
        if(bg)styles.push(`background-color:${bg}`);
        if(name!=="row"&&p.align==="center")styles.push("text-align:center");
        return `<div${styles.length?` style="${styles.join(";")}"`:""}>${content}</div>`;
      }
      case "radio-group":return c.map(v=>render(v,str(p.value))).join("");
      case "radio":case "checkbox":return `<div role="${name}" aria-checked="${p.checked===true||(selected!==undefined&&p.value===selected)}">${inner()}</div>`;
      case "button":return /^(copy|copied)$/i.test(inner().replace(/<[^>]+>/g,"").trim())?"":`<div style="border-width:1px;text-align:center">${inner()}</div>`;
      case "AsyncImage": {
        const state = componentState(p.__resolutionId);
        const images=Array.isArray(state.images)?state.images:[];
        if (!images.length) warnings.push("This illustration has no public image source.");
        return images.map(item => imageFigure(obj(item), state, p)).join("") ||
          `<p>[Image unavailable: ${escape(p.query || "illustration")}]</p>`;
      }
      default: {
        // Unrecognized layout wrappers must not erase their children's media.
        const content = inner();
        if (content) return content;
        throw Error("Unsupported UI component: " + name);
      }
    }
  }
  return render(tree);
}

function cleanFallback(source: string): string {
  return source.replace(/url([^]*)([^]*)/g,(_all,label:string,href:string)=>{
    const url=safeLinkHref(href);
    return url?`[${label.replace(/[\[\]]/g,"")}](${url.replace(/\(/g,"%28").replace(/\)/g,"%29")})`:label;
  }).replace(/(?:cite|image_group|navlist|entity)[\s\S]*?/g,"");
}

export function parseChatGPTRichMessage(source: string, metadataValue: unknown) {
  const metadata=obj(metadataValue),model=obj(metadata.model_dil_v2);
  if(typeof model.code!=="string")return parseRichMarkdown(source);
  const warnings:string[]=[];
  try {
    const html=staticHtml(staticTree(model.code,obj(model.constants)),metadata,warnings,source);
    const doc=parseHtmlTree(`<main>${html}</main>`);
    const main=descendants(doc,n=>tag(n)==="main")[0];
    const diagnostics={messages:warnings};
    const blocks:ContentBlock[]=parseSemanticBlocks(children(main),diagnostics);
    if(!blocks.length&&source.trim())throw Error("No readable UI content was recovered.");
    return {blocks,plainText:semanticBlocksToPlainText(blocks),warnings};
  } catch {
    return fallbackWithImages(source, metadata, model);
  }
}

function resolvedImages(state: Obj, warnings: string[]): ContentBlock[] {
  const blocks: ContentBlock[] = [];
  if (!Array.isArray(state.images)) return blocks;
  for (const image of state.images) {
    const doc = parseHtmlTree(imageFigure(obj(image), state, {}));
    const figure = descendants(doc, node => tag(node) === "figure")[0];
    if (figure) blocks.push(...parseSemanticBlocks([figure], { messages: warnings }));
  }
  return blocks;
}

// The fallback Markdown keeps image groups in reading order. The lookup
// table is keyed by resolution ID and its insertion order is unrelated.
function fallbackWithImages(source: string, metadata: Obj, model: Obj) {
  const fallback = str(model.fallbackMarkdown);
  const markdown = fallback.trim() && fallback.length <= 1_000_000 ? fallback : "";
  const results = obj(obj(obj(model.appData).opGenui).componentResults);
  const components = (Array.isArray(metadata.genui_components) ? metadata.genui_components : [])
    .map(obj).filter(c => c.type === "async_image" && Number.isInteger(c.start_index)
      && Number.isInteger(c.end_index) && Number(c.start_index) >= 0
      && Number(c.end_index) > Number(c.start_index) && Number(c.end_index) <= source.length)
    .sort((a,b) => Number(a.start_index) - Number(b.start_index));

  // Keep one Markdown parse so lists, code fences and references survive.
  // Only substitute standalone markers, never arbitrary user-supplied HTML.
  const anchors = new Map<string, Obj>();
  const marker = "chatpdf-image-";
  const groups = /^[ \t]*image_group([^\r\n]+)[ \t]*$/gm;
  // Queue repeated queries in source order. A missing marker must not
  // shift every subsequent image to the preceding section.
  const byKey = new Map<string, Obj[]>();
  for (const component of components.reverse()) {
    const original = source.slice(Number(component.start_index), Number(component.end_index));
    const key = /^<AsyncImage\s[^>]*?\b(?:query|ref)="([^"]+)"/.exec(original)?.[1];
    if (!key) continue;
    const queue = byKey.get(key) ?? [];
    queue.push(component);
    byKey.set(key, queue);
  }
  const marked = byKey.size && !markdown.includes(marker)
    ? markdown.replace(groups, (_match, json: string) => {
        let group: Obj;
        try { group = obj(JSON.parse(json)); } catch { return ""; }
        const keys = group.query ?? group.image_refs;
        if (!Array.isArray(keys)) return "";
        const component = byKey.get(str(keys[0]))?.pop();
        if (!component || !Object.hasOwn(results, str(component.component_resolution_id))) return "";
        const token = marker + anchors.size + "";
        anchors.set(token, component);
        return "\n\n" + token + "\n\n";
      }) : markdown;
  let result = parseRichMarkdown(markdown ? cleanFallback(marked) : source);
  const anchor = (block?: ContentBlock) => {
    if (block?.type !== "paragraph" || block.children.length !== 1) return;
    const child = block.children[0];
    return child.type === "text" ? anchors.get(child.text) : undefined;
  };
  // A Markdown fence or nested list may have swallowed a placeholder.
  // Never expose internal markers as printable text.
  if (anchors.size && result.blocks.filter(anchor).length !== anchors.size) {
    anchors.clear();
    result = parseRichMarkdown(cleanFallback(markdown));
  }
  result.warnings.push("An unsupported interactive component was converted to text.");

  const existing = new Set<string>();
  const collect = (blocks: ContentBlock[]) => {
    for (const block of blocks) {
      if (block.type === "image" && block.src) existing.add(block.src);
      if ("blocks" in block) collect(block.blocks);
      if ("items" in block) block.items.forEach(item => collect(item.blocks));
    }
  };
  collect(result.blocks);
  const used = new Set<string>();
  const imagesFor = (id: string) => {
    used.add(id);
    return resolvedImages(obj(obj(results[id]).state), result.warnings).filter(block => {
      if (block.type !== "image" || !block.src || existing.has(block.src)) return false;
      existing.add(block.src);
      return true;
    });
  };
  const blocks: ContentBlock[] = [];
  for (let i = 0; i < result.blocks.length; i++) {
    const first = anchor(result.blocks[i]);
    if (!first) { blocks.push(result.blocks[i]); continue; }
    const images = imagesFor(str(first.component_resolution_id));
    const second = anchor(result.blocks[i + 2]);
    // The text version flattens two captioned grid cells. Rebuild the pair
    // only when the original message confirms both cells of a two-column grid.
    if (second && result.blocks[i + 1]?.type === "paragraph" && result.blocks[i + 3]?.type === "paragraph"
      && /<grid\s+columns=\{2\}[^>]*>\s*<grid-item>\s*$/.test(source.slice(Math.max(0, Number(first.start_index)-180), Number(first.start_index)))
      && /<\/grid-item>\s*<grid-item>\s*$/.test(source.slice(Number(first.end_index), Number(second.start_index)))) {
      const right = imagesFor(str(second.component_resolution_id));
      blocks.push({ type: "layout", columns: 2, card: false, blocks: [
        { type: "layout", columns: 1, card: false, blocks: [...images, result.blocks[i+1]] },
        { type: "layout", columns: 1, card: false, blocks: [...right, result.blocks[i+3]] },
      ] });
      i += 3;
    } else blocks.push(...images);
  }
  // Preserve the previous recovery behavior only for genuinely unplaced images.
  for (const id of Object.keys(results)) if (!used.has(id)) blocks.push(...imagesFor(id));
  return { blocks, plainText: semanticBlocksToPlainText(blocks), warnings: result.warnings };
}
