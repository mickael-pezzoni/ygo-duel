/**
 * Éditeur de decks : liste des decks (Starter Decks officiels en lecture seule + decks de
 * l'utilisateur), contenu du deck courant, recherche dans toutes les cartes.
 */
import { ArrowLeft, ChevronDown, CircleCheck, Copy, Download, Globe, Plus, ShieldOff, Swords, Trash2, TriangleAlert, Upload, X } from "lucide-react";
import { ICON } from "./icons.tsx";
import { OcgPosition, OcgType } from "@n1xx1/ocgcore-wasm";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import type { CardMeta, CatalogCard, DeckInfo, MissingCard } from "../protocol.ts";
import { CardView } from "./CardView.tsx";
import { pictureUrl, usePictures } from "./pictures.ts";
import { Pic } from "./Pic.tsx";
import { deckFromYdk } from "./customDecks.ts";
import { saveMyDecks, useAccount } from "./account.ts";
import { GuestNotice } from "./AccountPanel.tsx";
import { addCard, deckProblems, fold, isExtraDeck, LIMITS, removeCard, toYdk, type Section } from "./deckRules.ts";
import { CardSheet } from "./CardSheet.tsx";
import { CardZoom } from "./CardZoom.tsx";
import { hoverFilter } from "./touch.ts";
import { resolveMissing, similarCards } from "./similar.ts";
import { deckRulesOf, FREE, useAllFormats, type FormatRules } from "./useFormat.ts";
import { FORMATS, formatInfo, RULES_LABEL, type FormatId } from "../formats.ts";
import { OnlineDecks } from "./OnlineDecks.tsx";
import { ATTRIBUTES, RACES, isMonster, type CardIndex } from "./text.ts";

export interface DeckBuilderProps {
  builtIn: DeckInfo[];
  catalog: CatalogCard[] | null;
  /** Cartes dont on a le texte complet (détail). */
  cards: CardIndex;
  requestCatalog(): void;
  requestCards(codes: number[]): void;
  onPlay(): void;
  /** Deck ouvert dans l'éditeur (adresse /decks/<id>), ou null : galerie des decks. */
  deckId: string | null;
  /** Ouvre un deck (id) ou revient à la galerie (null). */
  onOpenDeck(id: string | null): void;
}

type KindFilter = "all" | "monster" | "spell" | "trap" | "extra";
const PAGE = 60;

const KIND_LABEL: Record<KindFilter, string> = {
  all: "toutes les cartes", monster: "les monstres", extra: "les monstres d'Extra Deck", spell: "les Magies", trap: "les Pièges",
};

/** Filtre correspondant au type d'une carte tel que l'écrit YGOPRODeck (« Spell Card », « XYZ Monster »…). */
function kindOf(kind: string): KindFilter {
  if (/spell/i.test(kind)) return "spell";
  if (/trap/i.test(kind)) return "trap";
  if (/fusion|synchro|xyz|link/i.test(kind)) return "extra";
  if (/monster/i.test(kind)) return "monster";
  return "all";
}

/** Galerie : tous les decks, seulement les vôtres, ou seulement les exemples. */
type Show = "all" | "mine" | "examples";
const SHOW: [Show, string][] = [["all", "Tous"], ["mine", "Mes decks"], ["examples", "Starter Decks"]];
const SHOW_KEY = "ygo.deckGalleryShow";

export function DeckBuilder(props: DeckBuilderProps) {
  const { builtIn, catalog, requestCatalog } = props;
  useEffect(() => { if (!catalog) requestCatalog(); }, [catalog, requestCatalog]);

  const custom = useAccount().decks;
  const currentId = props.deckId ?? "";
  const [message, setMessage] = useState<string | null>(null);
  const [toSide, setToSide] = useState(false);
  const [cardSize, setCardSize] = useState<CardSize>(loadCardSize);
  const changeCardSize = (size: CardSize) => { setCardSize(size); localStorage.setItem(CARD_SIZE_KEY, size); };
  const [hover, setHoverState] = useState<{ code: number; from: "deck" | "search" } | null>(null);
  // Au doigt, pas de fiche au survol : appui long à la place (CardZoom).
  const hoverFrom = (from: "deck" | "search") => hoverFilter((code: number | null) => setHoverState(code ? { code, from } : null));
  const setHover = hoverFrom("deck");
  /** Position de la tuile survolée : la fiche s'affiche juste à côté. */
  const [anchor, setAnchor] = useState<DOMRect | null>(null);
  /** Galerie des decks, ou édition du deck courant. */
  const editing = props.deckId !== null;
  const [online, setOnline] = useState(false);
  /** Carte en cours de glisser-déposer, et d'où elle vient. */
  const dropRef = useRef<(d: Drag, target: DropTarget) => void>(() => {});
  const { drag, press } = usePointerDrag((d, t) => dropRef.current(d, t));
  /** Carte absente de la base qu'on est en train de remplacer (clé code/section). */
  const [replacing, setReplacing] = useState<MissingCard | null>(null);
  /** Texte imposé à la recherche (nom de la carte à remplacer), avec un compteur pour le réappliquer. */
  const [preset, setPreset] = useState<{ text: string; n: number }>({ text: "", n: 0 });

  const deck = custom.find((d) => d.id === currentId) ?? builtIn.find((d) => d.id === currentId) ?? null;
  const editable = custom.some((d) => d.id === currentId);
  const allFormats = useAllFormats(catalog);
  const rules = deck ? deckRulesOf(allFormats, deck) : FREE;
  const counts = useMemo(() => {
    const m = new Map<number, number>();
    if (deck) for (const c of [...deck.main, ...deck.extra, ...(deck.side ?? [])]) m.set(c, (m.get(c) ?? 0) + 1);
    return m;
  }, [deck]);
  /** Choix du format d'un nouveau deck. */
  const [choosing, setChoosing] = useState(false);
  const [show, setShow] = useState<Show>(() => (localStorage.getItem(SHOW_KEY) as Show | null) ?? "all");
  const setShowPref = (v: Show) => { setShow(v); localStorage.setItem(SHOW_KEY, v); };

  // Index pour l'affichage : catalogue (sans texte) complété par les cartes détaillées.
  const index = useMemo(() => {
    const m = new Map<number, CardMeta>();
    for (const c of catalog ?? []) m.set(c.code, { ...c, desc: "", strings: [] });
    for (const [code, c] of props.cards) m.set(code, c);
    return m;
  }, [catalog, props.cards]);

  // Texte complet de la carte survolée et des cartes du deck (types pour le tri).
  useEffect(() => {
    if (hover && !props.cards.get(hover.code)?.desc) props.requestCards([hover.code]);
  }, [hover]); // eslint-disable-line react-hooks/exhaustive-deps

  const save = (next: DeckInfo[]) => saveMyDecks(next);
  const update = (d: DeckInfo) => save(custom.map((x) => (x.id === d.id ? d : x)));
  const flash = (text: string) => { setMessage(text); setTimeout(() => setMessage((m) => (m === text ? null : m)), 2500); };

  const newId = () => `custom-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  const create = (format: FormatId) => {
    setChoosing(false);
    const d: DeckInfo = { id: newId(), name: "Nouveau deck", main: [], extra: [], side: [], ...(format !== "libre" ? { format } : {}) };
    save([...custom, d]);
    props.onOpenDeck(d.id);
  };
  const open = (id: string) => { props.onOpenDeck(id); setHoverState(null); };
  const duplicate = () => {
    if (!deck) return;
    const d: DeckInfo = { ...deck, id: newId(), name: editable ? `${deck.name} (copie)` : deck.name, side: [...(deck.side ?? [])] };
    save([...custom, d]);
    props.onOpenDeck(d.id);
    flash(editable ? "Deck dupliqué" : "Copie créée : vous pouvez la modifier");
  };
  /** Deck dont on demande la suppression (fenêtre de confirmation). */
  const [deleting, setDeleting] = useState<DeckInfo | null>(null);
  const remove = () => { if (deck && editable) setDeleting(deck); };
  const confirmDelete = () => {
    if (!deleting) return;
    save(custom.filter((d) => d.id !== deleting.id));
    flash(`« ${deleting.name} » supprimé`);
    if (props.deckId === deleting.id) props.onOpenDeck(null);
    setDeleting(null);
  };
  const confirmModal = deleting && <ConfirmDelete deck={deleting} onConfirm={confirmDelete} onCancel={() => setDeleting(null)} />;
  const rename = (name: string) => { if (deck && editable) update({ ...deck, name }); };
  const exportYdk = () => {
    if (!deck) return;
    const url = URL.createObjectURL(new Blob([toYdk(deck)], { type: "text/plain" }));
    const a = Object.assign(document.createElement("a"), { href: url, download: `${deck.name.replace(/[\\/:*?"<>|]/g, "_")}.ydk` });
    a.click();
    URL.revokeObjectURL(url);
  };
  const importFiles = async (files: FileList | null) => {
    if (!files?.length) return;
    const added: DeckInfo[] = [];
    for (const file of Array.from(files)) {
      const d = deckFromYdk(file.name.replace(/\.ydk$/i, ""), await file.text());
      if (d) added.push(d);
    }
    if (!added.length) return flash("Aucune carte trouvée dans ce fichier");
    save([...custom, ...added]);
    props.onOpenDeck(added[0]!.id);
    const unknown = added.flatMap((d) => [...d.main, ...d.extra, ...(d.side ?? [])]).filter((c) => catalog && !index.has(c));
    flash(unknown.length ? `Importé, mais ${new Set(unknown).size} carte(s) inconnue(s) de la base` : `${added.length} deck(s) importé(s)`);
  };

  const importOnline = (raw: DeckInfo, droppedRaw: number) => {
    // Variantes d'illustration et réimpressions : même carte que l'originale de notre base.
    const { deck: d, found } = catalog ? resolveMissing(raw, catalog) : { deck: raw, found: 0 };
    const dropped = droppedRaw - found;
    save([...custom, d]);
    props.onOpenDeck(d.id);
    setOnline(false);
    flash(dropped ? `« ${d.name} » importé : ${dropped} carte(s) à remplacer (voir en haut du deck)` : `« ${d.name} » importé`);
  };

  const add = (card: CatalogCard) => {
    if (!deck) return;
    if (!editable) return flash("Starter Deck : dupliquez-le pour le modifier");
    if (replacing) return replaceWith(card);
    const result = addCard(deck, card.code, card.type, toSide, rules);
    if (typeof result === "string") flash(result); else update(result);
  };
  const sameMissing = (a: MissingCard, b: MissingCard) => a.code === b.code && a.section === b.section;
  /** Remplace un exemplaire de la carte absente par `card`, dans la même partie du deck. */
  const replaceWith = (card: CatalogCard) => {
    if (!deck || !replacing) return;
    const result = addCard({ ...deck, missing: undefined }, card.code, card.type, replacing.section === "side", rules);
    if (typeof result === "string") return flash(result);
    const missing = (deck.missing ?? [])
      .map((m) => (sameMissing(m, replacing) ? { ...m, count: m.count - 1 } : m))
      .filter((m) => m.count > 0);
    update({ ...result, missing: missing.length ? missing : undefined });
    const left = missing.find((m) => sameMissing(m, replacing));
    setReplacing(left ?? null);
    if (!left) setPreset((p) => ({ text: "", n: p.n + 1 }));
    flash(`« ${replacing.name} » remplacée par « ${card.name} »${left ? ` (encore ${left.count})` : ""}`);
  };
  const startReplace = (m: MissingCard) => {
    if (!editable) return;
    if (replacing && sameMissing(replacing, m)) { setReplacing(null); return; }
    setReplacing(m);
    // Recherche sur le nom anglais (toujours connu de notre base) ; le français sinon.
    setPreset((p) => ({ text: m.nameEn || m.name, n: p.n + 1 }));
  };
  const dropMissing = (m: MissingCard) => {
    if (!deck) return;
    const missing = (deck.missing ?? []).filter((x) => !sameMissing(x, m));
    update({ ...deck, missing: missing.length ? missing : undefined });
    if (replacing && sameMissing(replacing, m)) setReplacing(null);
  };
  useEffect(() => { setReplacing(null); setMessage(null); }, [currentId]);
  // Decks déjà importés : on retrouve par leur nom les cartes « absentes » qui sont en fait dans la base.
  useEffect(() => {
    if (!catalog || !deck || !editable || !deck.missing?.length) return;
    const { deck: fixed, found } = resolveMissing(deck, catalog);
    if (!found) return;
    update(fixed);
    flash(`${found} carte(s) retrouvée(s) dans notre base sous un autre numéro (autre illustration) : remises dans le deck`);
  }, [catalog, currentId]); // eslint-disable-line react-hooks/exhaustive-deps

  const take = (section: Section, code: number) => {
    if (!deck) return;
    if (!editable) return flash("Starter Deck : dupliquez-le pour le modifier");
    update(removeCard(deck, section, code));
  };

  /**
   * Dépôt d'une carte glissée. Main et Extra forment « le deck » (la carte va d'elle-même dans le
   * bon des deux) ; le Side est à part ; la recherche sert de corbeille.
   */
  const drop = (d: Drag, target: DropTarget) => {
    if (!deck || !editable) return;
    const type = index.get(d.code)?.type ?? 0;
    if (target === "search") { if (d.from !== "search") update(removeCard(deck, d.from, d.code)); return; }
    const toSide = target === "side";
    if (d.from === "search") {
      if (replacing) return;
      const result = addCard(deck, d.code, type, toSide, rules);
      if (typeof result === "string") flash(result); else update(result);
      return;
    }
    if ((d.from === "side") === toSide) return; // déjà dans cette partie
    const result = addCard(removeCard(deck, d.from, d.code), d.code, type, toSide, rules);
    if (typeof result === "string") flash(result); else update(result);
  };
  dropRef.current = drop;
  // Parties où la carte glissée peut aller : son côté du deck (Main ou Extra selon la carte) et/ou le Side.
  const deckSide: Section = drag && isExtraDeck(index.get(drag.code)?.type ?? 0) ? "extra" : "main";
  const targets = new Set<Section>(!drag ? [] : drag.from === "search" ? [deckSide, "side"] : drag.from === "side" ? [deckSide] : ["side"]);
  const over = drag?.over && drag.over !== "search" ? (drag.over === "side" ? "side" : deckSide) : null;
  const landing = over && targets.has(over) ? over : null;
  const dnd = (section: Section) => ({
    drag: editable ? drag : null, onPress: editable ? press : undefined, lit: targets.has(section), over: landing === section,
  });

  const importButtons = (
    <>
      <label className="btn import__file"><Upload {...ICON} />Importer .ydk
        <input type="file" accept=".ydk,text/plain" multiple onChange={(e) => { void importFiles(e.target.files); e.target.value = ""; }} />
      </label>
      <button className="btn" disabled={!catalog} onClick={() => setOnline(true)}><Globe {...ICON} />Decks en ligne</button>
    </>
  );
  const onlineModal = online && catalog && <OnlineDecks index={index} onImport={importOnline} onClose={() => setOnline(false)} />;

  if (!editing || !deck) {
    return (
      <div className="gallery">
        {message && <div className="builder__msg gallery__msg">{message}</div>}
        <div className="gallery__head gallery__top">
          <h2>Decks</h2>
          <div className="seg__opts gallery__filter" role="tablist" aria-label="Afficher">
            {SHOW.map(([v, label]) => (
              <button key={v} className={show === v ? "is-on" : ""} onClick={() => setShowPref(v)}>{label}</button>
            ))}
          </div>
          <div className="gallery__actions">
            <button className="btn btn--primary" onClick={() => setChoosing(true)}><Plus {...ICON} />Nouveau deck</button>
            {importButtons}
          </div>
        </div>
        <GuestNotice />
        {FORMATS.map((f) => {
          const mine = show === "examples" ? [] : custom.filter((d) => formatInfo(d.format).id === f.id);
          const examples = show === "mine" ? [] : builtIn.filter((d) => formatInfo(d.format).id === f.id);
          if (!mine.length && !examples.length) return null;
          return (
            <DeckGallery key={f.id} title={f.label} note={f.description} format={f.id}
              decks={[...mine.map((deck) => ({ deck, mine: true })), ...examples.map((deck) => ({ deck, mine: false }))]}
              index={index} onOpen={open} formats={allFormats} onDelete={setDeleting}
              last={show === "examples" ? null : (
                <button className="deckbox deckbox--new" onClick={() => create(f.id)} title={`Créer un deck vide au format ${f.label}`}>
                  <span className="deckbox__box"><span className="deckbox__plus"><Plus size={40} strokeWidth={1.5} aria-hidden /></span><span className="deckbox__label">Nouveau deck {f.short}</span></span>
                  <span className="deckbox__meta">&nbsp;</span>
                </button>
              )} />
          );
        })}
        {show === "mine" && custom.length === 0 && (
          <p className="gallery__empty">Vous n'avez pas encore de deck : créez-en un, importez un fichier .ydk ou un deck en ligne, ou dupliquez un Starter Deck.</p>
        )}
        {onlineModal}
        {choosing && <FormatChooser onPick={create} onClose={() => setChoosing(false)} />}
        {confirmModal}
      </div>
    );
  }

  return (
    <div className="builder"
      onMouseOver={(e) => { const t = (e.target as Element).closest(".decktile"); if (t) setAnchor(t.getBoundingClientRect()); }}
      onScrollCapture={() => setHoverState(null)}>
      <section className="builder__deck">
        {deck ? (
          <>
            <div className="builder__head">
              <button className="btn builder__back" onClick={() => { props.onOpenDeck(null); setHoverState(null); }} title="Revenir à la liste des decks"><ArrowLeft {...ICON} />Mes decks</button>
              <input className="builder__name" value={deck.name} disabled={!editable} onChange={(e) => rename(e.target.value)} />
              <button className="btn" onClick={duplicate}><Copy {...ICON} />{editable ? "Dupliquer" : "Dupliquer pour modifier"}</button>
              <button className="btn" onClick={exportYdk}><Download {...ICON} />Exporter .ydk</button>
              {editable && <button className="btn btn--danger" onClick={remove}><Trash2 {...ICON} />Supprimer</button>}
              <button className="btn btn--primary" onClick={props.onPlay}><Swords {...ICON} />Jouer</button>
            </div>
            <FormatBar deck={deck} rules={rules} editable={editable} onChange={(patch) => update({ ...deck, ...patch })} />
            <Problems deck={deck} rules={rules} />
            {editable && (
              <p className="builder__help">
                <b>Clic</b> sur une carte de droite : l'ajouter · <b>clic</b> sur une carte du deck : en retirer un exemplaire ·{" "}
                <b>glisser</b> : la poser dans le Main/Extra ou le Side, la déplacer de l'un à l'autre, ou la ramener à droite pour la retirer
              </p>
            )}
            {message && <div className="builder__msg">{message}</div>}
            {deck.missing?.length ? (
              <MissingSection missing={deck.missing} replacing={replacing} onPick={startReplace} onDrop={dropMissing} />
            ) : null}
            <CardSizePicker size={cardSize} onChange={changeCardSize} />
            <div className={`deckcards deckcards--${cardSize}`}>
            <DeckSection title="Main Deck" section="main" codes={deck.main} limit={`${LIMITS.mainMin}-${LIMITS.mainMax}`} index={index} rules={rules} counts={counts} onTake={take} onHover={setHover} {...dnd("main")} />
            <DeckSection title="Extra Deck" section="extra" codes={deck.extra} limit={`${LIMITS.extraMax} max`} index={index} rules={rules} counts={counts} onTake={take} onHover={setHover} {...dnd("extra")} />
            <DeckSection title="Side Deck" section="side" codes={deck.side ?? []} limit={`${LIMITS.sideMax} max`} index={index} rules={rules} counts={counts} onTake={take} onHover={setHover} {...dnd("side")} />
            </div>
          </>
        ) : <p className="setup__note">Aucun deck sélectionné.</p>}
      </section>

      <section className={`builder__search ${drag && drag.from !== "search" ? "is-bin" : ""} ${drag?.over === "search" && drag.from !== "search" ? "is-over" : ""}`}
        data-drop="search">
        {catalog ? (
          <Search catalog={catalog} index={index} deck={deck} rules={rules} toSide={toSide} setToSide={setToSide} onAdd={add} onHover={hoverFrom("search")} editable={editable}
            onPress={editable ? press : undefined}
            preset={preset} replacing={replacing} onCancelReplace={() => setReplacing(null)} />
        ) : <div className="center"><span className="spinner" /> Chargement des cartes…</div>}
      </section>
      {onlineModal}
      {confirmModal}
      {drag && <DragGhost drag={drag} cards={index} landing={landing} />}
      {!drag && hover && anchor && index.get(hover.code) && <FloatingSheet code={hover.code} cards={index} anchor={anchor} />}
      <CardZoom cards={index} />
    </div>
  );
}

/** Fiche de carte posée à côté de la tuile survolée (à droite si la place le permet, sinon à gauche). */
function FloatingSheet({ code, cards, anchor }: { code: number; cards: CardIndex; anchor: DOMRect }) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const w = el.offsetWidth, h = el.offsetHeight, gap = 12, margin = 8;
    const vw = window.innerWidth, vh = window.innerHeight;
    let left = anchor.right + gap;
    if (left + w > vw - margin) left = anchor.left - gap - w;
    left = Math.max(margin, left);
    // Alignée sur le haut de la carte, remontée si elle dépasserait en bas.
    const top = Math.max(margin, Math.min(anchor.top - 20, vh - h - margin));
    setPos({ left, top });
  }, [anchor, code, cards]);
  return (
    <div ref={ref} className="builder__float" style={pos ? { left: pos.left, top: pos.top } : { visibility: "hidden" }}>
      <div className="hovercard__box"><CardSheet code={code} cards={cards} compact track={anchor} /></div>
    </div>
  );
}

/** Carte la plus représentative d'un deck : le monstre le plus joué (à égalité, le plus haut niveau). */
function coverOf(deck: DeckInfo, index: CardIndex): number | null {
  const counts = new Map<number, number>();
  for (const c of deck.main) counts.set(c, (counts.get(c) ?? 0) + 1);
  const score = (code: number, n: number) => {
    const m = index.get(code);
    return (m && m.type & OcgType.MONSTER ? 1000 : 0) + n * 100 + (m?.level ?? 0);
  };
  let best: number | null = null, bestScore = -1;
  for (const [code, n] of counts) { const sc = score(code, n); if (sc > bestScore) { best = code; bestScore = sc; } }
  return best ?? deck.extra[0] ?? null;
}

/** Couleur de la boîte, stable pour un deck donné. */
function hueOf(id: string): number {
  let h = 0;
  for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) % 360;
  return h;
}

function DeckGallery({ title, note, format, decks, index, onOpen, last, formats, onDelete }: {
  title: string; note?: string; format: FormatId; decks: { deck: DeckInfo; mine: boolean }[]; index: CardIndex; onOpen(id: string): void;
  formats: Record<FormatId, FormatRules>;
  /** Suppression (vos decks seulement : bouton corbeille sur la boîte). */
  onDelete(deck: DeckInfo): void;
  last?: ReactNode;
}) {
  const pictures = usePictures();
  const mine = decks.filter((d) => d.mine).length;
  return (
    <section className={`gallery__section gallery__section--${format}`}>
      <div className="gallery__head">
        <h2>{title}</h2>
        <span className="gallery__count">
          {mine > 0 && `${mine} à vous`}{mine > 0 && decks.length > mine && " · "}{decks.length > mine && `${decks.length - mine} Starter Deck${decks.length - mine > 1 ? "s" : ""}`}
        </span>
        {note && <small>{note}</small>}
      </div>
      <div className="gallery__grid">
        {decks.map(({ deck: d, mine }) => {
          const cover = coverOf(d, index);
          const ok = deckProblems(d, deckRulesOf(formats, d)).length === 0 && !d.missing?.length;
          const fmt = formatInfo(d.format);
          return (
            <div key={d.id} className={`deckbox__slot ${mine ? "" : "deckbox__slot--example"}`}>
            <button className="deckbox" style={{ "--hue": hueOf(d.id) } as CSSProperties} onClick={() => onOpen(d.id)}
              title={mine ? `Ouvrir « ${d.name} »` : `Ouvrir « ${d.name} » (Starter Deck, lecture seule : dupliquez-le pour le modifier)`}>
              <DeckBox3D cover={pictures && cover ? pictureUrl(cover) : null} name={d.name}
                format={fmt.id !== "libre" ? <span className={`deckbox__format fmt fmt--${fmt.id}`} title={fmt.description}>{fmt.short}</span> : null} />
            </button>
            {/* Pied de la tuile : composition et conformité (ouvre aussi le deck), corbeille pour vos decks. */}
            <div className="deckbox__foot">
              <button className="deckbox__meta" onClick={() => onOpen(d.id)} tabIndex={-1}>
                {d.main.length} cartes{d.extra.length ? ` · Extra ${d.extra.length}` : ""}{d.side?.length ? ` · Side ${d.side.length}` : ""}
                <b className={ok ? "is-ok" : "is-warn"}>{ok ? <CircleCheck size={14} aria-label="Deck conforme" /> : <TriangleAlert size={14} aria-label="Deck non conforme" />}</b>
              </button>
              {mine && (
                <button className="deckbox__delete" onClick={() => onDelete(d)} title={`Supprimer « ${d.name} »`} aria-label={`Supprimer ${d.name}`}>
                  <Trash2 size={13} strokeWidth={2.2} aria-hidden />
                </button>
              )}
            </div>
            {!mine && <span className="deckbox__example" title="Starter Deck officiel : lecture seule, dupliquez-le pour le modifier">Starter</span>}
            </div>
          );
        })}
        {last}
      </div>
    </section>
  );
}

/**
 * Boîte de deck en 3D (transformations CSS), fermée au repos : au survol, le couvercle s'ouvre sur sa
 * charnière arrière et laisse voir le paquet (la carte phare devant, par l'encoche pour le pouce).
 */
function DeckBox3D({ cover, name, format }: { cover: string | null; name: string; format: ReactNode }) {
  return (
    <span className="db3d">
      <span className="db3d__cube">
        <span className="db3d__face db3d__back" />
        <span className="db3d__face db3d__left" />
        <span className="db3d__face db3d__bottom" />
        <span className="db3d__cards">
          <span className="db3d__face db3d__cards-top" />
          <span className="db3d__face db3d__cards-front">{cover ? <Pic src={cover} /> : null}</span>
        </span>
        <span className="db3d__face db3d__right" />
        <span className="db3d__face db3d__front">
          <span className="db3d__window">{cover ? <Pic src={cover} /> : null}</span>
          <span className="db3d__name">{name}</span>
        </span>
        <span className="db3d__lid">
          <span className="db3d__face db3d__lid-top" />
          <span className="db3d__face db3d__lid-back" />
          <span className="db3d__face db3d__lid-left" />
          <span className="db3d__face db3d__lid-right" />
          <span className="db3d__face db3d__lid-front">{format}</span>
        </span>
      </span>
    </span>
  );
}

function Problems({ deck, rules }: { deck: DeckInfo; rules: FormatRules }) {
  const left = (deck.missing ?? []).reduce((n, m) => n + m.count, 0);
  const problems = [...deckProblems(deck, rules), ...(left ? [`${left} carte(s) à remplacer`] : [])];
  if (!problems.length) return <div className="builder__ok"><CircleCheck {...ICON} />Deck conforme</div>;
  return <div className="builder__problems">{problems.map((p) => <span key={p}><TriangleAlert size={14} aria-hidden />{p}</span>)}</div>;
}

/** Ordre d'affichage : monstres (niveau décroissant), magies, pièges, puis nom. */
function sortCodes(codes: number[], index: CardIndex): [number, number][] {
  const counts = new Map<number, number>();
  for (const c of codes) counts.set(c, (counts.get(c) ?? 0) + 1);
  const rank = (t: number) => (t & OcgType.MONSTER ? 0 : t & OcgType.SPELL ? 1 : 2);
  return [...counts.entries()].sort(([a], [b]) => {
    const ca = index.get(a), cb = index.get(b);
    if (!ca || !cb) return a - b;
    return rank(ca.type) - rank(cb.type) || cb.level - ca.level || ca.name.localeCompare(cb.name);
  });
}

/** Glisser-déposer : la carte et sa provenance (une partie du deck, ou la recherche). */
interface Drag { code: number; from: Section | "search" }
type DropTarget = Section | "search";
/** Glisser en cours : position du pointeur, inclinaison de la carte, zone survolée. */
interface Dragging extends Drag { x: number; y: number; tilt: number; over: DropTarget | null }
type Press = (e: ReactPointerEvent, d: Drag) => void;

/** Zone de dépôt sous le pointeur (éléments marqués data-drop). */
const dropAt = (x: number, y: number): DropTarget | null =>
  ((document.elementFromPoint(x, y)?.closest("[data-drop]") as HTMLElement | null)?.dataset.drop as DropTarget | undefined) ?? null;

/**
 * Glisser-déposer au pointeur : la carte suit le curseur (penchée selon la vitesse). Un simple clic
 * (moins de 5 px de mouvement) reste un clic.
 */
function usePointerDrag(onDrop: (d: Drag, target: DropTarget) => void) {
  const [drag, setDrag] = useState<Dragging | null>(null);
  const press: Press = (e, d) => {
    if (e.button !== 0) return;
    const x0 = e.clientX, y0 = e.clientY;
    let started = false, lastX = x0, tilt = 0;
    const move = (ev: PointerEvent) => {
      if (!started && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 5) return;
      started = true;
      tilt = Math.max(-18, Math.min(18, tilt * 0.7 + (ev.clientX - lastX) * 0.9));
      lastX = ev.clientX;
      setDrag({ ...d, x: ev.clientX, y: ev.clientY, tilt, over: dropAt(ev.clientX, ev.clientY) });
    };
    const up = (ev: PointerEvent) => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      if (!started) return;
      // Le clic qui suit le relâchement ne doit ni ajouter ni retirer de carte.
      window.addEventListener("click", (c) => { c.stopPropagation(); c.preventDefault(); }, { capture: true, once: true });
      setTimeout(() => setDrag(null));
      const target = ev.type === "pointerup" ? dropAt(ev.clientX, ev.clientY) : null;
      if (target) onDrop(d, target);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
  };
  return { drag, press };
}

/** La carte en main pendant le glisser. */
function DragGhost({ drag, cards, landing }: { drag: Dragging; cards: CardIndex; landing: Section | null }) {
  const bin = drag.over === "search" && drag.from !== "search";
  return (
    <div className={`dragghost ${landing ? "is-ok" : ""} ${bin ? "is-bin" : ""}`}
      style={{ left: drag.x, top: drag.y, "--tilt": `${drag.tilt}deg` } as CSSProperties}>
      <CardView card={{ code: drag.code, position: OcgPosition.FACEUP_ATTACK, attack: 0, defense: 0, level: 0 }} cards={cards} />
    </div>
  );
}

/** Props d'une tuile qu'on peut prendre (rien si le deck n'est pas modifiable). */
const pressable = (onPress: Press | undefined, d: Drag) => onPress ? {
  onPointerDown: (e: ReactPointerEvent) => onPress(e, d),
  onDragStart: (e: { preventDefault(): void }) => e.preventDefault(),
  "data-grab": "",
} : {};

type CardSize = "s" | "m" | "l";
const CARD_SIZE_KEY = "ygo.deckCardSize";
const CARD_SIZES: { id: CardSize; label: string }[] = [{ id: "s", label: "Petites" }, { id: "m", label: "Moyennes" }, { id: "l", label: "Grandes" }];
function loadCardSize(): CardSize {
  const v = localStorage.getItem(CARD_SIZE_KEY);
  return v === "s" || v === "m" || v === "l" ? v : "m";
}

/** Taille des cartes du deck (la recherche garde la sienne). */
function CardSizePicker({ size, onChange }: { size: CardSize; onChange: (s: CardSize) => void }) {
  return (
    <div className="cardsize" role="radiogroup" aria-label="Taille des cartes">
      <span className="cardsize__label">Taille des cartes</span>
      {CARD_SIZES.map((o, i) => (
        <button key={o.id} role="radio" aria-checked={size === o.id} className={`cardsize__opt ${size === o.id ? "is-on" : ""}`}
          onClick={() => onChange(o.id)} title={o.label}>
          <span className="cardsize__icon" style={{ "--k": i } as CSSProperties} aria-hidden />{o.label}
        </button>
      ))}
    </div>
  );
}

function DeckSection({ title, section, codes, limit, index, rules, counts, onTake, onHover, drag, onPress, lit, over }: {
  title: string; section: Section; codes: number[]; limit: string; index: CardIndex; rules: FormatRules; counts: Map<number, number>;
  onTake(section: Section, code: number): void; onHover(code: number | null): void;
  drag: Dragging | null; onPress?: Press; lit: boolean; over: boolean;
}) {
  const groups = sortCodes(codes, index);
  // Exemplaires dans tout le deck (la limite de la banlist compte Main + Extra + Side).
  const total = (code: number) => counts.get(code) ?? 0;
  const monsters = codes.filter((c) => (index.get(c)?.type ?? 0) & OcgType.MONSTER).length;
  const spells = codes.filter((c) => (index.get(c)?.type ?? 0) & OcgType.SPELL).length;
  const traps = codes.filter((c) => (index.get(c)?.type ?? 0) & OcgType.TRAP).length;
  return (
    <div className={`decksection ${lit ? "is-target" : ""} ${over ? "is-over" : ""}`}
      data-drop={section}>
      <h3>
        {title} <b>{codes.length}</b> <small>({limit})</small>
        {section === "main" && codes.length > 0 && <small className="decksection__split"> · {monsters} monstres · {spells} magies · {traps} pièges</small>}
      </h3>
      {groups.length === 0 ? <p className="setup__note">Vide — cliquez sur une carte à droite ou glissez-la ici.</p> : (
        <div className="decksection__grid">
          {groups.map(([code, n]) => (
            <div key={code} className={`decktile ${drag?.code === code && drag.from === section ? "is-dragged" : ""} ${banClass(rules, code, total(code))}`}
              title="Clic : retirer un exemplaire · glisser : déplacer (vers la droite : retirer)" {...pressable(onPress, { code, from: section })}>
              <CardView card={{ code, position: OcgPosition.FACEUP_ATTACK, attack: 0, defense: 0, level: 0 }} cards={index}
                onClick={() => onTake(section, code)} onHover={onHover} />
              <BanMark rules={rules} code={code} />
              <CopyCount rules={rules} code={code} n={n} total={total(code)} />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function Search({ catalog, index, deck, rules, toSide, setToSide, onAdd, onHover, editable, preset, replacing, onCancelReplace, onPress }: {
  catalog: CatalogCard[]; index: CardIndex; deck: DeckInfo | null; rules: FormatRules; toSide: boolean; setToSide(v: boolean): void;
  onAdd(card: CatalogCard): void; onHover(code: number | null): void; editable: boolean;
  preset: { text: string; n: number }; replacing: MissingCard | null; onCancelReplace(): void;
  onPress?: Press;
}) {
  const [text, setText] = useState("");
  useEffect(() => { if (preset.n) setText(preset.text); }, [preset]);
  const [kind, setKind] = useState<KindFilter>("all");
  const [attribute, setAttribute] = useState(0);
  const [race, setRace] = useState(0);
  const [level, setLevel] = useState(0);
  const [limit, setLimit] = useState(PAGE);
  /** Seulement les cartes autorisées dans le format du deck. */
  const [inFormat, setInFormat] = useState(true);
  /** Filtre banlist : toutes, interdites (0), limitées (1), semi-limitées (2), ou toute carte restreinte. */
  const [ban, setBan] = useState<"all" | "0" | "1" | "2" | "any">("all");

  const results = useMemo(() => {
    const q = fold(text.trim());
    const words = q ? q.split(/\s+/) : [];
    return catalog.filter((c) => {
      if (kind === "monster" && (!isMonster(c.type) || isExtraDeck(c.type))) return false;
      if (kind === "extra" && !isExtraDeck(c.type)) return false;
      if (kind === "spell" && !(c.type & OcgType.SPELL)) return false;
      if (kind === "trap" && !(c.type & OcgType.TRAP)) return false;
      if (attribute && !(c.attribute & attribute)) return false;
      if (race && !(c.race & race)) return false;
      if (level && c.level !== level) return false;
      if (inFormat && rules.hasPool && !rules.legal(c.code)) return false;
      if (ban !== "all") {
        const st = rules.status(c.code);
        if (st === null || (ban !== "any" && String(st) !== ban)) return false;
      }
      if (words.length) {
        // Recherche en français comme en anglais.
        const name = fold(c.name === c.nameEn ? c.name : `${c.name} ${c.nameEn}`);
        if (!words.every((w) => name.includes(w))) return false;
      }
      return true;
    });
  }, [catalog, text, kind, attribute, race, level, inFormat, ban, rules]);

  useEffect(() => setLimit(PAGE), [text, kind, attribute, race, level, inFormat, ban]);
  const similar = useMemo(() => (replacing ? similarCards(replacing, catalog) : []), [replacing, catalog]);
  const tile = (c: CatalogCard) => {
    const n = deck ? [...deck.main, ...deck.extra, ...(deck.side ?? [])].filter((x) => x === c.code).length : 0;
    return (
      <div key={c.code} className={`decktile ${banClass(rules, c.code, n)}`} title={replacing ? "Clic : remplacer par cette carte" : "Clic : ajouter au deck · glisser : poser dans le Main/Extra ou le Side"}
        {...pressable(replacing ? undefined : onPress, { code: c.code, from: "search" })}>
        <CardView card={{ code: c.code, position: OcgPosition.FACEUP_ATTACK, attack: 0, defense: 0, level: 0 }} cards={index}
          onClick={() => onAdd(c)} onHover={onHover} />
        <BanMark rules={rules} code={c.code} />
        {n > 0 && <CopyCount rules={rules} code={c.code} n={n} total={n} inSearch />}
      </div>
    );
  };
  const monsterFilters = kind === "all" || kind === "monster" || kind === "extra";

  return (
    <>
      <div className="search__filters">
        {replacing && (
          <div className="replacing">
            <span>Remplacer <b>{replacing.name}</b> : cliquez sur la carte équivalente</span>
            <button className="btn btn--small" onClick={onCancelReplace}><X size={14} aria-hidden />Annuler</button>
          </div>
        )}
        <input className="search__text" type="search" placeholder={`Rechercher parmi ${catalog.length.toLocaleString("fr")} cartes…`}
          value={text} onChange={(e) => setText(e.target.value)} autoFocus />
        <div className="search__row">
          <select value={kind} onChange={(e) => setKind(e.target.value as KindFilter)}>
            <option value="all">Toutes</option>
            <option value="monster">Monstres (Main)</option>
            <option value="extra">Extra Deck</option>
            <option value="spell">Magies</option>
            <option value="trap">Pièges</option>
          </select>
          {monsterFilters && (
            <>
              <select value={attribute} onChange={(e) => setAttribute(Number(e.target.value))}>
                <option value={0}>Attribut</option>
                {Object.entries(ATTRIBUTES).map(([bit, name]) => <option key={bit} value={bit}>{name}</option>)}
              </select>
              <select value={race} onChange={(e) => setRace(Number(e.target.value))}>
                <option value={0}>Type</option>
                {RACES.map(([bit, name]) => <option key={bit} value={bit}>{name}</option>)}
              </select>
              <select value={level} onChange={(e) => setLevel(Number(e.target.value))}>
                <option value={0}>Niveau</option>
                {Array.from({ length: 13 }, (_, i) => i).slice(1).map((n) => <option key={n} value={n}>{n}</option>)}
              </select>
            </>
          )}
        </div>
        {rules.id !== "libre" && (
          <div className="search__row search__meta">
            {rules.hasPool && <label title="Cacher les cartes sorties après la période du format"><input type="checkbox" checked={inFormat} onChange={(e) => setInFormat(e.target.checked)} /> Cartes du format seulement</label>}
            <select value={ban} onChange={(e) => setBan(e.target.value as typeof ban)} title="Filtrer selon la banlist">
              <option value="all">Banlist : toutes</option>
              <option value="any">Restreintes (0, 1, 2)</option>
              <option value="0">Interdites</option>
              <option value="1">Limitées (1)</option>
              <option value="2">Semi-limitées (2)</option>
            </select>
          </div>
        )}
        <div className="search__row search__meta">
          <span>{results.length.toLocaleString("fr")} résultat(s)</span>
          <label><input type="checkbox" checked={toSide} onChange={(e) => setToSide(e.target.checked)} /> Ajouter au Side Deck</label>
        </div>
        {!editable && <p className="setup__note">Starter Deck en lecture seule : « Dupliquer pour modifier ».</p>}
      </div>
      <div className="search__results">
        {replacing && results.length === 0 && (
          <div className="replacing__empty">
            <p>« {replacing.name} » n'existe pas dans notre base.{similar.length ? " Voici les cartes qui lui ressemblent le plus (nom, archétype, cartes citées dans son texte) :" : " Cherchez un équivalent avec un autre nom ou les filtres."}</p>
          </div>
        )}
        {replacing && similar.length > 0 && (
          <>
            {results.length > 0 && <div className="replacing__title">Cartes proches de « {replacing.name} »</div>}
            {similar.map(tile)}
            <div className="replacing__title">{results.length ? "Résultats de la recherche" : ""}</div>
          </>
        )}
        {replacing && results.length === 0 && (
          <div className="replacing__empty replacing__empty--more">
            <button className="btn" onClick={() => { setText(""); setKind(kindOf(replacing.kind)); }}>
              Voir {KIND_LABEL[kindOf(replacing.kind)]}
            </button>
          </div>
        )}
        {results.slice(0, limit).map(tile)}
        {results.length > limit && <MoreOnScroll key={limit} onMore={() => setLimit(limit + PAGE)} />}
      </div>
    </>
  );
}


/** Bas de la liste : la page suivante arrive quand on s'en approche en faisant défiler (bouton en secours). */
function MoreOnScroll({ onMore }: { onMore(): void }) {
  const ref = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let root: Element | null = el.parentElement;
    while (root && !/(auto|scroll)/.test(getComputedStyle(root).overflowY)) root = root.parentElement;
    const io = new IntersectionObserver((e) => { if (e.some((x) => x.isIntersecting)) { io.disconnect(); onMore(); } }, { root, rootMargin: "400px 0px" });
    io.observe(el);
    return () => io.disconnect();
  }, [onMore]);
  return <button ref={ref} className="btn search__more" onClick={onMore}><ChevronDown {...ICON} />Afficher plus</button>;
}

/** Cartes d'un deck importé absentes de notre base : on clique pour chercher un équivalent. */
function MissingSection({ missing, replacing, onPick, onDrop }: {
  missing: MissingCard[]; replacing: MissingCard | null; onPick(m: MissingCard): void; onDrop(m: MissingCard): void;
}) {
  const pictures = usePictures();
  const total = missing.reduce((n, m) => n + m.count, 0);
  const current = replacing ? missing.find((m) => m.code === replacing.code && m.section === replacing.section) : null;
  const where = { main: "Main", extra: "Extra", side: "Side" } as const;
  return (
    <div className="decksection missing">
      <h3>À remplacer <b>{total}</b> <small>cartes absentes de notre base — cliquez sur une carte pour chercher un équivalent</small></h3>
      <div className="decksection__grid">
        {missing.map((m) => {
          const on = current === m;
          return (
            <div key={`${m.section}-${m.code}`} className={`decktile missing__tile ${on ? "is-on" : ""}`} title={`${m.name}${m.nameEn && m.nameEn !== m.name ? ` (${m.nameEn})` : ""}`}>
              <div className="card missing__card" onClick={() => onPick(m)}>
                {pictures ? <Pic src={pictureUrl(m.code)} loading="lazy" onError={(e) => { e.currentTarget.style.display = "none"; }} /> : null}
                <span className="missing__name">{m.name}</span>
              </div>
              {m.count > 1 && <span className="decktile__count">×{m.count}</span>}
              {m.section !== "main" && <span className="missing__where">{where[m.section]}</span>}
              <button className="missing__drop" title="Retirer sans remplacer" onClick={() => onDrop(m)}><X size={12} strokeWidth={3} aria-hidden /></button>
            </div>
          );
        })}
      </div>
      {current && (
        <div className="missing__detail">
          <b>{current.name}</b>{current.nameEn && current.nameEn !== current.name && <small> — {current.nameEn}</small>}
          {current.kind && <span className="chip">{current.kind}</span>}
          <p>{current.desc || "Texte indisponible."}</p>
        </div>
      )}
    </div>
  );
}

const BAN_LABEL = ["Interdite", "Limitée", "Semi-limitée"] as const;

/** Classe d'une tuile selon la banlist : interdite, au-delà de la limite, hors format. */
function banClass(rules: FormatRules, code: number, n: number): string {
  if (!rules.legal(code)) return "is-outside";
  const max = rules.limit(code);
  if (max === 0) return "is-forbidden";
  return n > max ? "is-overlimit" : "";
}

/** Pastille de banlist (coin haut gauche) : ⊘ interdite, 1 limitée, 2 semi-limitée, ou « hors format ». */
function BanMark({ rules, code }: { rules: FormatRules; code: number }) {
  if (!rules.legal(code)) return <span className="ban ban--out" title="Hors format : sortie après la période de ce format">hors format</span>;
  const st = rules.status(code);
  if (st === null) return null;
  return <span className={`ban ban--${st}`} title={`${BAN_LABEL[st]} : ${st} exemplaire${st > 1 ? "s" : ""} au maximum`}>{st === 0 ? "⊘" : st}</span>;
}

/** Exemplaires : « ×2 », ou « 2/1 » quand la banlist limite la carte (rouge si dépassé). */
function CopyCount({ rules, code, n, total, inSearch }: { rules: FormatRules; code: number; n: number; total: number; inSearch?: boolean }) {
  const max = rules.limit(code);
  const restricted = max < LIMITS.copies;
  if (!restricted && n < 2 && !inSearch) return null;
  const cls = `decktile__count ${inSearch ? "decktile__count--in" : ""} ${total > max ? "is-over" : total === max && restricted ? "is-full" : ""}`;
  return <span className={cls} title={`${total} exemplaire(s) dans le deck · ${max} autorisé(s)`}>{restricted || inSearch ? `${inSearch ? n : total}/${max}` : `×${n}`}</span>;
}

/** Barre du format du deck : choix du format, règles du duel, option pour ignorer la banlist. */
function FormatBar({ deck, rules, editable, onChange }: {
  deck: DeckInfo; rules: FormatRules; editable: boolean; onChange(patch: Partial<DeckInfo>): void;
}) {
  const info = formatInfo(deck.format);
  return (
    <div className={`formatbar fmtbar--${info.id}`}>
      <span className={`fmt fmt--${info.id}`}>{info.short}</span>
      <select value={info.id} disabled={!editable} onChange={(e) => onChange({ format: e.target.value === "libre" ? undefined : e.target.value as FormatId })}
        title="Format du deck : cartes autorisées, banlist et règles du duel">
        {FORMATS.map((f) => <option key={f.id} value={f.id}>{f.label}</option>)}
      </select>
      <span className="formatbar__desc">{info.description}{info.id !== "libre" && <> Duel en <b>{RULES_LABEL[info.rules]}</b>.</>}</span>
      {info.remote && (
        <label className={`formatbar__ignore ${deck.ignoreBanlist ? "is-on" : ""}`} data-icon title="Garder le format (cartes, règles) mais sans limite d'exemplaires">
          <input type="checkbox" checked={!!deck.ignoreBanlist} disabled={!editable} onChange={(e) => onChange({ ignoreBanlist: e.target.checked || undefined })} />
          <ShieldOff size={14} aria-hidden />Ignorer la banlist
        </label>
      )}
      {rules.state === "loading" && <span className="formatbar__state"><span className="spinner" /> banlist…</span>}
      {rules.state === "error" && <span className="formatbar__state is-error"><TriangleAlert size={14} aria-hidden />banlist indisponible (hors ligne ?)</span>}
      {rules.state === "ready" && rules.updated && <span className="formatbar__state" title="Banlist et cartes autorisées téléchargées depuis YGOPRODeck à cette date (mises à jour chaque semaine)">données du {new Date(rules.updated).toLocaleDateString("fr")}</span>}
    </div>
  );
}

/** Choix du format à la création d'un deck. */
function FormatChooser({ onPick, onClose }: { onPick(f: FormatId): void; onClose(): void }) {
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [onClose]);
  return (
    <div className="overlay" onClick={onClose}>
      <div className="overlay__box formatchooser" onClick={(e) => e.stopPropagation()}>
        <h2>Nouveau deck : quel format ?</h2>
        <div className="formatchooser__list">
          {FORMATS.map((f) => (
            <button key={f.id} className={`formatchooser__opt fmtopt--${f.id}`} onClick={() => onPick(f.id)}>
              <span className={`fmt fmt--${f.id}`}>{f.short}</span>
              <b>{f.label}</b>
              <small>{f.description}</small>
            </button>
          ))}
        </div>
        <p className="setup__note">Le format se change ensuite dans l'éditeur ; la banlist peut y être ignorée.</p>
      </div>
    </div>
  );
}

/** Confirmation de suppression d'un deck (Échap : annuler, Entrée : supprimer). */
function ConfirmDelete({ deck, onConfirm, onCancel }: { deck: DeckInfo; onConfirm(): void; onCancel(): void }) {
  const cancelRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    cancelRef.current?.focus();
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCancel();
      else if (e.key === "Enter" && document.activeElement !== cancelRef.current) onConfirm();
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [onConfirm, onCancel]);
  const n = deck.main.length + deck.extra.length + (deck.side?.length ?? 0);
  return (
    <div className="overlay overlay--top" onClick={onCancel}>
      <div className="overlay__box confirm" role="alertdialog" aria-labelledby="confirm-title" onClick={(e) => e.stopPropagation()}>
        <div className="confirm__icon" aria-hidden="true">
          <Trash2 size={26} />
        </div>
        <h2 id="confirm-title">Supprimer « {deck.name} » ?</h2>
        <p>Ce deck de {n} carte{n > 1 ? "s" : ""} sera définitivement supprimé. Pensez à l'exporter en .ydk si vous voulez le garder.</p>
        <div className="confirm__actions">
          <button ref={cancelRef} className="btn" onClick={onCancel}>Annuler</button>
          <button className="btn btn--danger" onClick={onConfirm}><Trash2 {...ICON} />Supprimer</button>
        </div>
      </div>
    </div>
  );
}
