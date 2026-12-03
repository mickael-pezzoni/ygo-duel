/**
 * Éditeur de decks : liste des decks (exemples en lecture seule + decks de
 * l'utilisateur), contenu du deck courant, recherche dans toutes les cartes.
 */
import { OcgPosition, OcgType } from "@n1xx1/ocgcore-wasm";
import { useEffect, useMemo, useState } from "react";
import type { CardMeta, CatalogCard, DeckInfo } from "../protocol.ts";
import { CardView } from "./CardView.tsx";
import { deckFromYdk, loadCustomDecks, saveCustomDecks } from "./customDecks.ts";
import { addCard, deckProblems, fold, isExtraDeck, LIMITS, removeCard, toYdk, type Section } from "./deckRules.ts";
import { ATTRIBUTES, RACES, isMonster, typeLine, type CardIndex } from "./text.ts";
import { missingPictures, pictureUrl, usePictures } from "./pictures.ts";

export interface DeckBuilderProps {
  builtIn: DeckInfo[];
  catalog: CatalogCard[] | null;
  /** Cartes dont on a le texte complet (détail). */
  cards: CardIndex;
  requestCatalog(): void;
  requestCards(codes: number[]): void;
  onPlay(): void;
}

type KindFilter = "all" | "monster" | "spell" | "trap" | "extra";
const PAGE = 120;

export function DeckBuilder(props: DeckBuilderProps) {
  const { builtIn, catalog, requestCatalog } = props;
  useEffect(() => { if (!catalog) requestCatalog(); }, [catalog, requestCatalog]);

  const [custom, setCustom] = useState<DeckInfo[]>(loadCustomDecks);
  const [currentId, setCurrentId] = useState<string>(() => custom[0]?.id ?? builtIn[0]?.id ?? "");
  const [message, setMessage] = useState<string | null>(null);
  const [toSide, setToSide] = useState(false);
  const [hover, setHover] = useState<number | null>(null);

  const deck = custom.find((d) => d.id === currentId) ?? builtIn.find((d) => d.id === currentId) ?? null;
  const editable = custom.some((d) => d.id === currentId);

  // Index pour l'affichage : catalogue (sans texte) complété par les cartes détaillées.
  const index = useMemo(() => {
    const m = new Map<number, CardMeta>();
    for (const c of catalog ?? []) m.set(c.code, { ...c, desc: "", strings: [] });
    for (const [code, c] of props.cards) m.set(code, c);
    return m;
  }, [catalog, props.cards]);

  // Texte complet de la carte survolée et des cartes du deck (types pour le tri).
  useEffect(() => {
    if (hover && !props.cards.get(hover)?.desc) props.requestCards([hover]);
  }, [hover]); // eslint-disable-line react-hooks/exhaustive-deps

  const save = (next: DeckInfo[]) => { setCustom(next); saveCustomDecks(next); };
  const update = (d: DeckInfo) => save(custom.map((x) => (x.id === d.id ? d : x)));
  const flash = (text: string) => { setMessage(text); setTimeout(() => setMessage((m) => (m === text ? null : m)), 2500); };

  const newId = () => `custom-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  const create = () => {
    const d: DeckInfo = { id: newId(), name: "Nouveau deck", main: [], extra: [], side: [] };
    save([...custom, d]);
    setCurrentId(d.id);
  };
  const duplicate = () => {
    if (!deck) return;
    const d: DeckInfo = { ...deck, id: newId(), name: editable ? `${deck.name} (copie)` : deck.name, side: [...(deck.side ?? [])] };
    save([...custom, d]);
    setCurrentId(d.id);
    flash(editable ? "Deck dupliqué" : "Copie créée : vous pouvez la modifier");
  };
  const remove = () => {
    if (!deck || !editable || !confirm(`Supprimer « ${deck.name} » ?`)) return;
    const next = custom.filter((d) => d.id !== deck.id);
    save(next);
    setCurrentId(next[0]?.id ?? builtIn[0]?.id ?? "");
  };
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
    setCurrentId(added[0]!.id);
    const unknown = added.flatMap((d) => [...d.main, ...d.extra, ...(d.side ?? [])]).filter((c) => catalog && !index.has(c));
    flash(unknown.length ? `Importé, mais ${new Set(unknown).size} carte(s) inconnue(s) de la base` : `${added.length} deck(s) importé(s)`);
  };

  const add = (card: CatalogCard) => {
    if (!deck) return;
    if (!editable) return flash("Deck d'exemple : dupliquez-le pour le modifier");
    const result = addCard(deck, card.code, card.type, toSide);
    if (typeof result === "string") flash(result); else update(result);
  };
  const take = (section: Section, code: number) => {
    if (!deck) return;
    if (!editable) return flash("Deck d'exemple : dupliquez-le pour le modifier");
    update(removeCard(deck, section, code));
  };

  return (
    <div className="builder">
      <aside className="builder__decks">
        <div className="builder__actions">
          <button className="btn btn--primary" onClick={create}>Nouveau deck</button>
          <label className="btn import__file">Importer .ydk
            <input type="file" accept=".ydk,text/plain" multiple onChange={(e) => { void importFiles(e.target.files); e.target.value = ""; }} />
          </label>
        </div>
        <DeckList title="Mes decks" decks={custom} current={currentId} onPick={setCurrentId} empty="Aucun deck : créez-en un ou dupliquez un exemple." />
        <DeckList title="Exemples" decks={builtIn} current={currentId} onPick={setCurrentId} />
        <Detail code={hover} cards={index} />
      </aside>

      <section className="builder__deck">
        {deck ? (
          <>
            <div className="builder__head">
              <input className="builder__name" value={deck.name} disabled={!editable} onChange={(e) => rename(e.target.value)} />
              <button className="btn" onClick={duplicate}>{editable ? "Dupliquer" : "Dupliquer pour modifier"}</button>
              <button className="btn" onClick={exportYdk}>Exporter .ydk</button>
              {editable && <button className="btn btn--danger" onClick={remove}>Supprimer</button>}
              <button className="btn btn--primary" onClick={props.onPlay}>Jouer</button>
            </div>
            <Problems deck={deck} />
            {message && <div className="builder__msg">{message}</div>}
            <DeckSection title="Main Deck" section="main" codes={deck.main} limit={`${LIMITS.mainMin}-${LIMITS.mainMax}`} index={index} onTake={take} onHover={setHover} />
            <DeckSection title="Extra Deck" section="extra" codes={deck.extra} limit={`${LIMITS.extraMax} max`} index={index} onTake={take} onHover={setHover} />
            <DeckSection title="Side Deck" section="side" codes={deck.side ?? []} limit={`${LIMITS.sideMax} max`} index={index} onTake={take} onHover={setHover} />
          </>
        ) : <p className="setup__note">Aucun deck sélectionné.</p>}
      </section>

      <section className="builder__search">
        {catalog ? (
          <Search catalog={catalog} index={index} deck={deck} toSide={toSide} setToSide={setToSide} onAdd={add} onHover={setHover} editable={editable} />
        ) : <div className="center"><span className="spinner" /> Chargement des cartes…</div>}
      </section>
    </div>
  );
}

function DeckList({ title, decks, current, onPick, empty }: {
  title: string; decks: DeckInfo[]; current: string; onPick(id: string): void; empty?: string;
}) {
  return (
    <div className="decklist">
      <h4 className="side__title">{title}</h4>
      {decks.length === 0 && empty && <p className="setup__note decklist__empty">{empty}</p>}
      <ul>
        {decks.map((d) => (
          <li key={d.id} className={d.id === current ? "is-current" : ""} onClick={() => onPick(d.id)}>
            <span>{d.name}</span>
            <small>{d.main.length}{d.extra.length ? ` + ${d.extra.length}` : ""}</small>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Problems({ deck }: { deck: DeckInfo }) {
  const problems = deckProblems(deck);
  if (!problems.length) return <div className="builder__ok">✓ Deck conforme</div>;
  return <div className="builder__problems">{problems.map((p) => <span key={p}>⚠ {p}</span>)}</div>;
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

function DeckSection({ title, section, codes, limit, index, onTake, onHover }: {
  title: string; section: Section; codes: number[]; limit: string; index: CardIndex;
  onTake(section: Section, code: number): void; onHover(code: number | null): void;
}) {
  const groups = sortCodes(codes, index);
  const monsters = codes.filter((c) => (index.get(c)?.type ?? 0) & OcgType.MONSTER).length;
  const spells = codes.filter((c) => (index.get(c)?.type ?? 0) & OcgType.SPELL).length;
  const traps = codes.filter((c) => (index.get(c)?.type ?? 0) & OcgType.TRAP).length;
  return (
    <div className="decksection">
      <h3>
        {title} <b>{codes.length}</b> <small>({limit})</small>
        {section === "main" && codes.length > 0 && <small className="decksection__split"> · {monsters} monstres · {spells} magies · {traps} pièges</small>}
      </h3>
      {groups.length === 0 ? <p className="setup__note">Vide — cliquez sur une carte à droite pour l'ajouter.</p> : (
        <div className="decksection__grid">
          {groups.map(([code, n]) => (
            <div key={code} className="decktile" title="Clic : retirer un exemplaire">
              <CardView card={{ code, position: OcgPosition.FACEUP_ATTACK, attack: 0, defense: 0, level: 0 }} cards={index}
                onClick={() => onTake(section, code)} onHover={onHover} />
              {n > 1 && <span className="decktile__count">×{n}</span>}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function Search({ catalog, index, deck, toSide, setToSide, onAdd, onHover, editable }: {
  catalog: CatalogCard[]; index: CardIndex; deck: DeckInfo | null; toSide: boolean; setToSide(v: boolean): void;
  onAdd(card: CatalogCard): void; onHover(code: number | null): void; editable: boolean;
}) {
  const [text, setText] = useState("");
  const [kind, setKind] = useState<KindFilter>("all");
  const [attribute, setAttribute] = useState(0);
  const [race, setRace] = useState(0);
  const [level, setLevel] = useState(0);
  const [limit, setLimit] = useState(PAGE);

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
      if (words.length) {
        const name = fold(c.name);
        if (!words.every((w) => name.includes(w))) return false;
      }
      return true;
    });
  }, [catalog, text, kind, attribute, race, level]);

  useEffect(() => setLimit(PAGE), [text, kind, attribute, race, level]);
  const monsterFilters = kind === "all" || kind === "monster" || kind === "extra";

  return (
    <>
      <div className="search__filters">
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
        <div className="search__row search__meta">
          <span>{results.length.toLocaleString("fr")} résultat(s)</span>
          <label><input type="checkbox" checked={toSide} onChange={(e) => setToSide(e.target.checked)} /> Ajouter au Side Deck</label>
        </div>
        {!editable && <p className="setup__note">Deck d'exemple en lecture seule : « Dupliquer pour modifier ».</p>}
      </div>
      <div className="search__results">
        {results.slice(0, limit).map((c) => {
          const n = deck ? [...deck.main, ...deck.extra, ...(deck.side ?? [])].filter((x) => x === c.code).length : 0;
          return (
            <div key={c.code} className="decktile" title="Clic : ajouter au deck">
              <CardView card={{ code: c.code, position: OcgPosition.FACEUP_ATTACK, attack: 0, defense: 0, level: 0 }} cards={index}
                onClick={() => onAdd(c)} onHover={onHover} />
              {n > 0 && <span className="decktile__count decktile__count--in">{n}</span>}
            </div>
          );
        })}
        {results.length > limit && <button className="btn search__more" onClick={() => setLimit(limit + PAGE)}>Afficher plus</button>}
      </div>
    </>
  );
}

function Detail({ code, cards }: { code: number | null; cards: CardIndex }) {
  const pictures = usePictures();
  const card = code ? cards.get(code) : undefined;
  if (!card) return <div className="detail detail--empty">Survolez une carte pour lire son texte.</div>;
  return (
    <div className="detail">
      {pictures && !missingPictures.has(card.code) && (
        <img className="detail__pic" key={card.code} src={pictureUrl(card.code, "full")} alt="" onError={(e) => { e.currentTarget.style.display = "none"; }} />
      )}
      <div className="detail__name">{card.name}</div>
      <div className="detail__type">{typeLine(card)}</div>
      {isMonster(card.type) && <div className="detail__stats">Niveau {card.level} · ATK {card.attack} / DEF {card.defense}</div>}
      <p className="detail__desc">{card.desc || "…"}</p>
    </div>
  );
}
