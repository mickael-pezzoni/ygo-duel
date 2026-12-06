/**
 * Decks publiés par les joueurs sur YGOPRODeck : on cherche, on regarde la liste,
 * et « Importer » en fait une copie dans « Mes decks ». Les cartes que notre
 * base ne connaît pas (trop récentes, sans script) sont retirées et signalées.
 */
import { ChevronDown, Download, X } from "lucide-react";
import { ICON } from "./icons.tsx";
import { useEffect, useMemo, useState } from "react";
import type { DeckInfo, MissingCard } from "../protocol.ts";
import type { FormatId } from "../formats.ts";
import { pictureUrl, usePictures } from "./pictures.ts";
import { Pic } from "./Pic.tsx";
import type { CardIndex } from "./text.ts";

/** Catégories du site ; on garde celles jouables avec les règles normales. */
const FORMATS: [string, string][] = [
  ["", "Toutes"],
  ["Tournament Meta Decks", "Tournoi (méta)"],
  ["Meta Decks", "Méta"],
  ["Non-Meta Decks", "Hors méta"],
  ["Fun/Casual Decks", "Fun"],
  ["Anime Decks", "Anime"],
  ["Master Duel Decks", "Master Duel"],
  ["Goat Format Decks", "Goat (2005)"],
  ["Edison Format Decks", "Edison (2010)"],
  ["Theorycrafting Decks", "Théorie"],
];

interface RemoteDeck {
  deckNum: number;
  deck_name: string;
  username: string;
  format: string;
  submit_date: string;
  cover_card: string | number;
  pretty_url: string;
  deck_views: number;
  main_deck: string;
  extra_deck: string | null;
  side_deck?: string | null;
}

interface Found {
  id: number;
  name: string;
  author: string;
  format: string;
  date: string;
  cover: number;
  url: string;
  views: number;
  main: number[];
  extra: number[];
  side: number[];
}

/** Les noms viennent du site avec des entités HTML (&amp;…). */
function decode(text: string): string {
  const el = document.createElement("textarea");
  el.innerHTML = text;
  return el.value;
}

function codes(raw: string | null | undefined): number[] {
  try {
    const list = JSON.parse(raw ?? "[]") as unknown;
    return Array.isArray(list) ? list.map(Number).filter((n) => Number.isInteger(n) && n > 0) : [];
  } catch {
    return [];
  }
}

function toFound(d: RemoteDeck): Found {
  return {
    id: d.deckNum, name: decode(d.deck_name), author: d.username, format: d.format, date: d.submit_date,
    cover: Number(d.cover_card), url: `https://ygoprodeck.com/deck/${d.pretty_url}`, views: d.deck_views,
    main: codes(d.main_deck), extra: codes(d.extra_deck), side: codes(d.side_deck),
  };
}

/** Format de jeu d'un deck publié, d'après sa catégorie (les autres sont importés en format libre). */
const FORMAT_OF: Record<string, FormatId> = {
  "Goat Format Decks": "goat", "Edison Format Decks": "edison", "Tournament Meta Decks": "tcg", "Meta Decks": "tcg", "Master Duel Decks": "tcg",
};

const formatLabel = (f: string) => FORMATS.find(([k]) => k === f)?.[1] ?? f;

export type RemoteText = Pick<MissingCard, "name" | "nameEn" | "desc" | "kind">;

/** Nom et texte de cartes absentes de notre base (relais /api/cardnames vers YGOPRODeck). */
export async function fetchCardTexts(codes: number[]): Promise<Record<number, RemoteText>> {
  const out: Record<number, RemoteText> = {};
  const unique = [...new Set(codes)];
  for (let i = 0; i < unique.length; i += 80) {
    try {
      const r = await fetch(`/api/cardnames?ids=${unique.slice(i, i + 80).join(",")}`);
      if (r.ok) Object.assign(out, await r.json());
    } catch {
      // hors ligne : les cartes restent sans nom
    }
  }
  return out;
}

export function OnlineDecks({ index, onImport, onClose }: {
  /** Cartes connues de notre base (catalogue). */
  index: CardIndex;
  onImport(deck: DeckInfo, dropped: number): void;
  onClose(): void;
}) {
  const pictures = usePictures();
  const [name, setName] = useState("");
  const [query, setQuery] = useState("");
  const [format, setFormat] = useState("Tournament Meta Decks");
  const [results, setResults] = useState<Found[]>([]);
  const [offset, setOffset] = useState(0);
  const [more, setMore] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [picked, setPicked] = useState<Found | null>(null);
  const [texts, setTexts] = useState<Record<number, RemoteText>>({});

  // La recherche part 400 ms après la dernière frappe.
  useEffect(() => {
    const t = setTimeout(() => setQuery(name.trim()), 400);
    return () => clearTimeout(t);
  }, [name]);

  useEffect(() => { setResults([]); setOffset(0); setPicked(null); }, [query, format]);

  useEffect(() => {
    let live = true;
    const params = new URLSearchParams({ offset: String(offset) });
    if (query) params.set("name", query);
    if (format) params.set("format", format);
    setLoading(true);
    setError(null);
    fetch(`/api/decks?${params}`)
      .then((r) => (r.ok ? r.json() as Promise<RemoteDeck[]> : Promise.reject(new Error(String(r.status)))))
      .then((list) => {
        if (!live) return;
        const found = (Array.isArray(list) ? list : []).map(toFound).filter((d) => d.main.length > 0);
        setResults((prev) => (offset === 0 ? found : [...prev, ...found.filter((f) => !prev.some((p) => p.id === f.id))]));
        setMore(list.length >= 20);
        setPicked((p) => p ?? found[0] ?? null);
      })
      .catch(() => { if (live) setError("Impossible de joindre YGOPRODeck (connexion ?)"); })
      .finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, [query, format, offset]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  // Illustrations alternatives (numéros propres à YGOPRODeck) ramenées à la carte d'origine.
  const [alts, setAlts] = useState<Record<number, number>>({});
  useEffect(() => {
    fetch(`${import.meta.env.BASE_URL}data/alts.json`).then((r) => (r.ok ? r.json() : {})).then(setAlts).catch(() => {});
  }, []);
  const view = useMemo(() => {
    const canon = (c: number) => (index.has(c) ? c : alts[c] !== undefined && index.has(alts[c]!) ? alts[c]! : c);
    return results.map((d) => ({ ...d, main: d.main.map(canon), extra: d.extra.map(canon), side: d.side.map(canon) }));
  }, [results, alts, index]);
  const shown = picked ? view.find((d) => d.id === picked.id) ?? picked : null;

  const unknownCodes = (d: Found) => [...d.main, ...d.extra, ...d.side].filter((c) => !index.has(c));
  const unknown = (d: Found) => unknownCodes(d).length;

  // Noms des cartes inconnues du deck regardé.
  useEffect(() => {
    if (!shown) return;
    const want = unknownCodes(shown).filter((c) => !texts[c]);
    if (!want.length) return;
    let live = true;
    void fetchCardTexts(want).then((t) => { if (live) setTexts((old) => ({ ...old, ...t })); });
    return () => { live = false; };
  }, [shown]); // eslint-disable-line react-hooks/exhaustive-deps

  const importDeck = async (d: Found) => {
    const known = (list: number[]) => list.filter((c) => index.has(c));
    const all = { ...texts, ...(await fetchCardTexts(unknownCodes(d).filter((c) => !texts[c]))) };
    const missing: MissingCard[] = [];
    for (const section of ["main", "extra", "side"] as const) {
      const counts = new Map<number, number>();
      for (const c of d[section]) if (!index.has(c)) counts.set(c, (counts.get(c) ?? 0) + 1);
      for (const [code, count] of counts) {
        const t = all[code];
        missing.push({ code, section, count, name: t?.name ?? `Carte ${code}`, nameEn: t?.nameEn ?? "", desc: t?.desc ?? "", kind: t?.kind ?? "" });
      }
    }
    const deck: DeckInfo = {
      id: `custom-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      name: d.name, main: known(d.main), extra: known(d.extra), side: known(d.side),
      ...(missing.length ? { missing } : {}),
      ...(FORMAT_OF[d.format] ? { format: FORMAT_OF[d.format] } : {}),
    };
    onImport(deck, unknown(d));
  };

  return (
    <div className="online" onClick={onClose}>
      <div className="online__box" onClick={(e) => e.stopPropagation()}>
        <header className="online__head">
          <h2>Decks en ligne <small>publiés par les joueurs sur YGOPRODeck</small></h2>
          <button className="btn" onClick={onClose}><X {...ICON} />Fermer</button>
        </header>
        <div className="online__filters">
          <input className="search__text" autoFocus placeholder="Nom du deck (en anglais : Blue-Eyes, Dark Magician, HERO…)"
            value={name} onChange={(e) => setName(e.target.value)} />
          <div className="online__formats">
            {FORMATS.map(([key, label]) => (
              <button key={key} className={`chip online__format ${format === key ? "is-on" : ""}`} onClick={() => setFormat(key)}>{label}</button>
            ))}
          </div>
        </div>
        <div className="online__body">
          <ul className="online__list">
            {view.map((d) => {
              const missing = unknown(d);
              return (
                <li key={d.id} className={`online__item ${picked?.id === d.id ? "is-picked" : ""}`} onClick={() => setPicked(d)}>
                  {pictures ? <Pic className="online__cover" src={pictureUrl(d.cover)} loading="lazy" /> : <span className="online__cover" />}
                  <div className="online__meta">
                    <b>{d.name}</b>
                    <span>{formatLabel(d.format)} · {d.author} · {d.date}</span>
                    <span>{d.main.length} + {d.extra.length} cartes{missing > 0 && <em> · {missing} inconnue(s)</em>}</span>
                  </div>
                </li>
              );
            })}
            {loading && <li className="online__status"><span className="spinner" /> Recherche…</li>}
            {error && <li className="online__status">{error}</li>}
            {!loading && !error && results.length === 0 && <li className="online__status">Aucun deck trouvé.</li>}
            {!loading && more && <li><button className="btn online__more" onClick={() => setOffset(results.length)}><ChevronDown {...ICON} />Plus de decks</button></li>}
          </ul>
          <DeckPreview deck={shown} unknown={shown ? unknown(shown) : 0} index={index} texts={texts} pictures={pictures} onImport={(d) => void importDeck(d)} />
        </div>
      </div>
    </div>
  );
}

function DeckPreview({ deck, unknown, index, texts, pictures, onImport }: {
  deck: Found | null; unknown: number; index: CardIndex; texts: Record<number, RemoteText>; pictures: boolean; onImport(d: Found): void;
}) {
  const groups = useMemo(() => {
    if (!deck) return [];
    const count = (list: number[]) => {
      const m = new Map<number, number>();
      for (const c of list) m.set(c, (m.get(c) ?? 0) + 1);
      return [...m];
    };
    return ([["Main Deck", deck.main], ["Extra Deck", deck.extra], ["Side Deck", deck.side]] as const)
      .filter(([, l]) => l.length > 0).map(([title, l]) => [title, l.length, count(l)] as const);
  }, [deck]);
  if (!deck) return <div className="online__preview online__status">Choisissez un deck pour voir ses cartes.</div>;
  return (
    <div className="online__preview">
      <div className="online__previewhead">
        <div>
          <b>{deck.name}</b>
          <a href={deck.url} target="_blank" rel="noreferrer">voir sur YGOPRODeck ↗</a>
        </div>
        <button className="btn btn--primary" onClick={() => onImport(deck)}><Download {...ICON} />Importer dans Mes decks</button>
      </div>
      {unknown > 0 && (
        <p className="online__warn">{unknown} carte(s) absente(s) de notre base (souvent trop récentes, en pointillés) :
          elles iront dans « À remplacer », où vous pourrez choisir une carte équivalente.</p>
      )}
      {groups.map(([title, total, cards]) => (
        <div key={title}>
          <h4 className="online__section">{title} <small>{total}</small></h4>
          <div className="online__cards">
            {cards.map(([code, n]) => {
              const known = index.has(code);
              return (
                <div key={code} className={`online__card ${known ? "" : "is-unknown"}`} title={index.get(code)?.name ?? `Absente de notre base : ${texts[code]?.name ?? code}`}>
                  {pictures ? <Pic src={pictureUrl(code)} loading="lazy" /> : <span>{index.get(code)?.name ?? code}</span>}
                  {n > 1 && <i>×{n}</i>}
                </div>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}
