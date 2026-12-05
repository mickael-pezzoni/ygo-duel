/**
 * Lecture d'une base .cdb (format EDOPro / BabelCDB) avec sql.js.
 * sql.js fonctionne aussi dans le navigateur : seule la source des octets change.
 */
import initSqlJs, { type SqlJsConfig } from "sql.js";
import { OcgType } from "@n1xx1/ocgcore-wasm";
import type { CardData } from "../engine/DuelEngine.ts";

export interface CardInfo {
  data: CardData;
  name: string;
  desc: string;
  /** Nom anglais (d'origine), conservé quand une traduction remplace `name`. */
  nameEn: string;
  /** Textes str1…str16 (descriptions d'effets : description = code × 16 + index). */
  strings: string[];
}

/** Accès en lecture aux infos de cartes (ce dont les joueurs/IA ont besoin). */
export interface CardLookup {
  get(code: number): CardInfo | undefined;
}

export class CardDatabase implements CardLookup {
  private constructor(private readonly cards: Map<number, CardInfo>) {}

  /** Construit la base à partir d'un ou plusieurs .cdb (les suivants complètent/écrasent). */
  static async fromBuffers(buffers: Uint8Array[], sqlConfig?: SqlJsConfig): Promise<CardDatabase> {
    const SQL = await initSqlJs(sqlConfig);
    const cards = new Map<number, CardInfo>();
    for (const buffer of buffers) {
      const db = new SQL.Database(buffer);
      try {
        // setcode et race peuvent dépasser 2^53 : on les lit en texte pour les convertir en bigint.
        const rows = db.exec(`
          SELECT d.id, d.alias, CAST(d.setcode AS TEXT), d.type, d.atk, d.def, d.level,
                 CAST(d.race AS TEXT), d.attribute, t.name, t.desc,
                 t.str1, t.str2, t.str3, t.str4, t.str5, t.str6, t.str7, t.str8,
                 t.str9, t.str10, t.str11, t.str12, t.str13, t.str14, t.str15, t.str16
          FROM datas d JOIN texts t ON t.id = d.id`);
        for (const row of rows[0]?.values ?? []) {
          const [id, alias, setcode, type, atk, def, level, race, attribute, name, desc, ...strs] = row as [
            number, number, string, number, number, number, number, string, number, string, string, ...(string | null)[]
          ];
          const strings = strs.map((t) => t ?? "");
          cards.set(id, { data: toCardData(id, alias, setcode, type, atk, def, level, race, attribute), name, nameEn: name, desc, strings });
        }
      } finally {
        db.close();
      }
    }
    return new CardDatabase(cards);
  }

  /**
   * Remplace noms et textes par leur traduction ({ code: [nom, texte] }).
   * Les variantes d'illustration (alias) reprennent la traduction de l'original.
   * Rend le nombre de cartes traduites.
   */
  applyTranslations(texts: Record<string, [string, string]>): number {
    let n = 0;
    for (const info of this.cards.values()) {
      // Variante d'illustration (alias du même nom) : texte de l'originale. Un alias d'un autre nom est
      // une autre carte (« toujours traitée comme… ») : elle garde son texte anglais plutôt que celui d'une autre.
      const original = info.data.alias ? this.cards.get(info.data.alias) : undefined;
      const t = texts[info.data.code] ?? (original && original.nameEn === info.nameEn ? texts[info.data.alias!] : undefined);
      if (!t) continue;
      info.name = t[0];
      if (t[1]) info.desc = t[1];
      n++;
    }
    return n;
  }

  get size(): number {
    return this.cards.size;
  }

  get(code: number): CardInfo | undefined {
    return this.cards.get(code);
  }

  /** cardReader synchrone attendu par le moteur. */
  readonly cardReader = (code: number): CardData | null => this.cards.get(code)?.data ?? null;

  name(code: number): string {
    return this.cards.get(code)?.name ?? `#${code}`;
  }

  /** Itère sur toutes les cartes (utile pour ANNOUNCE_CARD). */
  all(): IterableIterator<CardInfo> {
    return this.cards.values();
  }
}

function toCardData(
  code: number, alias: number, setcode: string, type: number, atk: number, def: number,
  level: number, race: string, attribute: number,
): CardData {
  // setcode : jusqu'à 4 archétypes de 16 bits empaquetés dans un entier 64 bits.
  const setcodes: number[] = [];
  let packed = BigInt.asUintN(64, BigInt(setcode));
  while (packed > 0n) {
    const s = Number(packed & 0xffffn);
    if (s) setcodes.push(s);
    packed >>= 16n;
  }
  const isLink = (type & OcgType.LINK) !== 0;
  return {
    code,
    alias,
    setcodes,
    type,
    // level : niveau sur l'octet bas, échelles pendule sur les octets hauts.
    level: level & 0xff,
    lscale: (level >>> 24) & 0xff,
    rscale: (level >>> 16) & 0xff,
    attribute,
    race: BigInt.asUintN(64, BigInt(race)),
    attack: atk,
    // Pour un monstre Lien, la colonne def contient les flèches.
    defense: isLink ? 0 : def,
    link_marker: isLink ? def : 0,
  };
}
