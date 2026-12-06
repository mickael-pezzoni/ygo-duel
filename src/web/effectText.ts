/**
 * Traduction en français des textes d'effets du moteur (str1…str16 de la base : « Add 1 "HERO"
 * monster from your Deck to your hand »…). Aucune base française de ces textes n'existe ; ils sont
 * courts et très répétitifs, d'où un petit traducteur grammatical :
 *   - phrases toutes faites (table) ;
 *   - sinon : verbe + groupe nominal (nombre, type, archétype, Niveau, Attribut…) + compléments
 *     (« depuis votre Deck », « à votre main », « contrôlé par votre adversaire »…), avec les accords ;
 *   - les noms entre guillemets deviennent le nom français de la carte quand on le connaît.
 * Une phrase dont il reste un mot non traduit est rendue telle quelle (en anglais) : mieux vaut
 * l'anglais que du franglais.
 */

/** Nom français d'une carte d'après son nom anglais (undefined : inconnue, archétype…). */
export type FrenchName = (english: string) => string | undefined;

interface Np { fr: string; fem: boolean; plural: boolean }

const ATTRIBUTES: Record<string, string> = {
  DARK: "TÉNÈBRES", LIGHT: "LUMIÈRE", WATER: "EAU", FIRE: "FEU", EARTH: "TERRE", WIND: "VENT", DIVINE: "DIVIN",
};
const RACES: Record<string, string> = {
  "Beast-Warrior": "Bête-Guerrier", "Winged Beast": "Bête Ailée", "Sea Serpent": "Serpent de Mer", "Divine-Beast": "Bête Divine",
  Dragon: "Dragon", Spellcaster: "Magicien", Zombie: "Zombie", Warrior: "Guerrier", Beast: "Bête", Fiend: "Démon", Fairy: "Elfe",
  Insect: "Insecte", Dinosaur: "Dinosaure", Reptile: "Reptile", Fish: "Poisson", Aqua: "Aqua", Pyro: "Pyro", Thunder: "Tonnerre",
  Rock: "Rocher", Plant: "Plante", Machine: "Machine", Psychic: "Psychique", Wyrm: "Wyrm", Cyberse: "Cyberse", Illusion: "Illusion",
};
/** Types de cartes : [singulier, pluriel, féminin]. Du plus long au plus court. */
const NOUNS: [RegExp, string, string, boolean][] = [
  [/^Spell\/Trap Cards?/, "carte Magie/Piège", "cartes Magie/Piège", true],
  [/^Spells?\/Traps?/, "Magie/Piège", "Magies/Pièges", true],
  [/^Field Spells?/, "Magie de Terrain", "Magies de Terrain", true],
  [/^Equip Spells?/, "Magie d'Équipement", "Magies d'Équipement", true],
  [/^Continuous Spells?/, "Magie Continue", "Magies Continues", true],
  [/^Continuous Traps?/, "Piège Continu", "Pièges Continus", false],
  [/^Quick-Play Spells?/, "Magie Jeu-Rapide", "Magies Jeu-Rapide", true],
  [/^Normal Traps?/, "Piège Normal", "Pièges Normaux", false],
  [/^Counter Traps?/, "Piège Contre", "Pièges Contre", false],
  [/^Ritual Spells?/, "Magie Rituelle", "Magies Rituelles", true],
  [/^Spell Cards?/, "carte Magie", "cartes Magie", true],
  [/^Trap Cards?/, "carte Piège", "cartes Piège", true],
  [/^Spells?/, "Magie", "Magies", true],
  [/^Traps?/, "Piège", "Pièges", false],
  [/^Fusion Monsters?/, "Monstre Fusion", "Monstres Fusion", false],
  [/^Synchro Monsters?/, "Monstre Synchro", "Monstres Synchro", false],
  [/^Xyz Monsters?/, "Monstre Xyz", "Monstres Xyz", false],
  [/^Link Monsters?/, "Monstre Lien", "Monstres Lien", false],
  [/^Ritual Monsters?/, "Monstre Rituel", "Monstres Rituels", false],
  [/^Pendulum Monsters?/, "Monstre Pendule", "Monstres Pendule", false],
  [/^Effect Monsters?/, "Monstre à Effet", "Monstres à Effet", false],
  [/^Normal Monsters?/, "Monstre Normal", "Monstres Normaux", false],
  [/^Tuner monsters?/i, "monstre Syntoniseur", "monstres Syntoniseurs", false],
  [/^Tuners?/, "Syntoniseur", "Syntoniseurs", false],
  [/^Tokens?/, "Jeton", "Jetons", false],
  [/^monsters?/i, "monstre", "monstres", false],
  [/^cards?/i, "carte", "cartes", true],
];

const LOCATIONS: [RegExp, string][] = [
  [/^Extra Deck/, "Extra Deck"], [/^Main Deck/, "Main Deck"], [/^Deck/i, "Deck"], [/^hand/i, "main"],
  [/^(?:GY|Graveyard)/i, "Cimetière"], [/^field/i, "Terrain"], [/^Pendulum Zone/i, "Zone Pendule"],
  [/^Spell & Trap Zone|^Spell\/Trap Zone/i, "Zone Magie & Piège"], [/^Monster Zone/i, "Zone Monstre"],
];

/** Phrases toutes faites (noms entre guillemets remplacés par « X » ; ‹X› dans la traduction). */
const EXACT: Record<string, string> = {
  "Special Summon": "Invocation Spéciale", "Destroy": "Destruction", "Search": "Recherche", "Inflict damage": "Infliger des dégâts",
  "Add to hand": "Ajouter à la main", "Activate 1 of these effects": "Activer 1 de ces effets", "Return to hand": "Renvoyer dans la main",
  "Banish": "Bannissement", "Equip": "Équipement", "Increase ATK": "Augmenter l'ATK", "Draw": "Pioche", "Draw card": "Piocher une carte",
  "Gain attack": "Gagner de l'ATK", "Gain ATK": "Gagner de l'ATK", "Send to Graveyard": "Envoyer au Cimetière", "Send to GY": "Envoyer au Cimetière",
  "Send to the GY": "Envoyer au Cimetière", "Negate": "Annuler", "Negate effect": "Annuler l'effet", "Negate effects": "Annuler les effets",
  "Return to deck": "Renvoyer dans le Deck", "Return to Deck": "Renvoyer dans le Deck", "Return to the Deck": "Renvoyer dans le Deck",
  "Gain LP": "Gagner des LP", "Negate attack": "Annuler l'attaque", "Negate the attack": "Annuler l'attaque", "Change battle position": "Changer la position de combat",
  "Change position": "Changer la position", "Activate": "Activer", "Place counter": "Placer un compteur", "Place counters": "Placer des compteurs",
  "Set": "Poser", "Take control": "Prendre le contrôle", "Change ATK": "Changer l'ATK", "Damage": "Dégâts", "Add card": "Ajouter une carte",
  "Change Level": "Changer le Niveau", "Change level": "Changer le Niveau", "Excavate": "Excaver", "Negate the activation": "Annuler l'activation",
  "Negate activation": "Annuler l'activation", "Attach": "Attacher", "Negate that effect": "Annuler cet effet", "Negate the effect": "Annuler l'effet",
  "Change to face-down Defense Position": "Mettre en Position de Défense face verso", "Change to defense position": "Mettre en Position de Défense",
  "Change to Defense Position": "Mettre en Position de Défense", "Increase level": "Augmenter le Niveau", "Increase Level": "Augmenter le Niveau",
  "Coin toss": "Pile ou face", "Toss a coin": "Lancer une pièce", "Reduce ATK": "Réduire l'ATK", "Decrease ATK": "Diminuer l'ATK", "Lower attack": "Diminuer l'ATK",
  "Select effect": "Choisir un effet", "Synchro Summon": "Invocation Synchro", "Normal Summon": "Invocation Normale", "Xyz Summon": "Invocation Xyz",
  "Fusion Summon": "Invocation Fusion", "Ritual Summon": "Invocation Rituelle", "Link Summon": "Invocation Lien", "Negate and destroy": "Annuler et détruire",
  "Equip this card": "Équiper cette carte", "Apply 1 of these effects": "Appliquer 1 de ces effets", "Return to the hand": "Renvoyer dans la main",
  "Token": "Jeton", "Flip into face-down Defense Position": "Retourner en Position de Défense face verso", "Attack again": "Attaquer de nouveau",
  "Back to hand": "Retour dans la main", "Shuffle": "Mélanger", "Copy effect": "Copier l'effet", "Search card": "Chercher une carte", "Halve ATK": "Diviser l'ATK par deux",
  "Reduce damage to 0": "Réduire les dégâts à 0", "Direct attack": "Attaque directe", "Reduce Level": "Réduire le Niveau", "Recover": "Récupérer des LP",
  "Self-destruct": "Autodestruction", "Self Destruct": "Autodestruction", "Apply effects": "Appliquer les effets", "Destroy and inflict damage": "Détruire et infliger des dégâts",
  "Discard hand": "Défausser la main", "Increase ATK and DEF": "Augmenter l'ATK et la DEF", "Increase ATK/DEF": "Augmenter l'ATK/DEF", "Apply these effects in sequence": "Appliquer ces effets dans l'ordre",
  "Negate and destroy Spell Card": "Annuler et détruire la carte Magie", "Place spell counter": "Placer un Compteur Magie", "Double ATK": "Doubler l'ATK",
  "Special Summon token": "Invoquer Spécialement un Jeton", "Special Summon Token": "Invoquer Spécialement un Jeton", "Destroy and Special Summon": "Détruire et Invoquer Spécialement",
  "Discard": "Défausser", "Search and Set": "Chercher et Poser", "Search or Special Summon": "Chercher ou Invoquer Spécialement", "Attack twice": "Attaquer deux fois",
  "Shuffle to Deck": "Mélanger dans le Deck", "Shuffle into the Deck": "Mélanger dans le Deck", "Shuffle it into the Deck": "La mélanger dans le Deck",
  "Monster destruction": "Destruction de monstre", "Effect already used": "Effet déjà utilisé", "Destroy Spell/Trap": "Détruire une Magie/Piège",
  "Top of the Deck": "Dessus du Deck", "Bottom of Deck": "Dessous du Deck", "Return to hand and Special Summon": "Renvoyer dans la main et Invoquer Spécialement",
  "Cannot be destroyed by battle": "Ne peut pas être détruit au combat", "Change name": "Changer le nom", "Can be activated this turn": "Peut être activée ce tour",
  "Loses ATK and DEF": "Perd de l'ATK et de la DEF", "Activate only": "Activer seulement", "Multiple attacks": "Attaques multiples", "Recover LP": "Récupérer des LP",
  "Apply an effect": "Appliquer un effet", "Destroy and damage": "Détruire et infliger des dégâts", "S/T Destruction": "Destruction de Magie/Piège",
  "Activate effect now?": "Activer l'effet maintenant ?", "Take damage": "Subir des dégâts", "Flip face-down": "Retourner face verso", "Prevent destruction": "Empêcher la destruction",
  "Move": "Déplacer", "LP Recovery": "Récupération de LP", "Banish and Special Summon": "Bannir et Invoquer Spécialement", "Place in Pendulum Zone": "Placer en Zone Pendule",
  "Place this card in your Pendulum Zone": "Placer cette carte dans votre Zone Pendule", "Normal Summon without Tribute": "Invoquer Normalement sans Sacrifice",
  "Normal Summon without Tributing": "Invoquer Normalement sans Sacrifice", "Draw 1": "Piocher 1 carte", "Draw 2": "Piocher 2 cartes", "Look at your opponent's Extra Deck": "Regarder l'Extra Deck de votre adversaire",
  "Attach as Xyz Material": "Attacher comme Matériel Xyz", "Select the card to add to your hand or Special Summon": "Choisissez la carte à ajouter à votre main ou à Invoquer Spécialement",
  "Select the card to add to your hand or send to the GY": "Choisissez la carte à ajouter à votre main ou à envoyer au Cimetière",
  "Select the monster to add to your hand or Special Summon": "Choisissez le monstre à ajouter à votre main ou à Invoquer Spécialement",
  "Select the card to place on top of your Deck": "Choisissez la carte à placer sur le dessus de votre Deck", "Place in Spell/Trap zone instead of destruction": "Placer en Zone Magie & Piège au lieu d'être détruite",
  "Place it on the top of the Deck": "La placer sur le dessus du Deck", "Place it on the bottom of the Deck": "La placer en dessous du Deck",
  "Negate the activation, and if you do, destroy that card": "Annuler l'activation, et si vous le faites, détruire cette carte",
  "Negate the activation and destroy that card": "Annuler l'activation et détruire cette carte", "Activate 1 effect according to Attribute(s)": "Activer 1 effet selon le ou les Attributs",
  "Normal Summon (‹X›)": "Invocation Normale (‹X›)", "Special Summon (‹X›)": "Invocation Spéciale (‹X›)", "Tribute Summon (‹X›)": "Invocation Sacrifice (‹X›)",
  "Pendulum Summon (‹X›)": "Invocation Pendule (‹X›)", "Affected by ‹X›": "Affecté par ‹X›", "Activate using ‹X›": "Activer avec ‹X›",
  "Summoned with ‹X›": "Invoqué avec ‹X›", "Summoned by ‹X›": "Invoqué par ‹X›", "Summoned using ‹X›": "Invoqué avec ‹X›", "Special Summoned by ‹X›": "Invoqué Spécialement par ‹X›",
  "Set with ‹X›": "Posé avec ‹X›", "Activate effect of ‹X›?": "Activer l'effet de ‹X› ?", "Activate the effect of ‹X›?": "Activer l'effet de ‹X› ?",
  "Use the effect of ‹X› to avoid destruction?": "Utiliser l'effet de ‹X› pour éviter la destruction ?", "Activate ‹X› effect to avoid destruction?": "Activer l'effet de ‹X› pour éviter la destruction ?",
  "Apply 1 of the ‹X› effects?": "Appliquer 1 des effets de ‹X› ?", "Xyz Summon by using ‹X›": "Invoquer par Xyz avec ‹X›",
  "Maintain ‹X› by Tributing 1 monster?": "Maintenir ‹X› en Sacrifiant 1 monstre ?", "Negate effect by destroying ‹X›?": "Annuler l'effet en détruisant ‹X› ?",
  "Tribute Summon by Tributing 1 Tribute Summoned monster": "Invoquer par Sacrifice en Sacrifiant 1 monstre Invoqué par Sacrifice",
  "Affected by ‹X›: Skip their next Battle Phase": "Affecté par ‹X› : passe sa prochaine Battle Phase",
  "Synchro Summon using this card you control": "Invoquer par Synchronisation avec cette carte que vous contrôlez",
  "Xyz Summon by using another ‹X› monster": "Invoquer par Xyz avec un autre monstre ‹X›",
};

const VERBS: [RegExp, string][] = [
  [/^Special Summon/, "Invoquer Spécialement"], [/^Normal Summon/, "Invoquer Normalement"], [/^Tribute Summon/, "Invoquer par Sacrifice"],
  [/^Fusion Summon/, "Invoquer par Fusion"], [/^Synchro Summon/, "Invoquer par Synchronisation"], [/^Xyz Summon/, "Invoquer par Xyz"],
  [/^Link Summon/, "Invoquer par Lien"], [/^Ritual Summon/, "Invoquer Rituellement"], [/^Pendulum Summon/, "Invoquer par Pendule"],
  [/^Take control of/, "Prendre le contrôle de"], [/^Look at/, "Regarder"], [/^Add/, "Ajouter"], [/^Search/, "Chercher"], [/^Destroy/, "Détruire"],
  [/^Banish/, "Bannir"], [/^Send/, "Envoyer"], [/^Return/, "Renvoyer"], [/^Shuffle/, "Mélanger"], [/^Draw/, "Piocher"], [/^Discard/, "Défausser"],
  [/^Set/, "Poser"], [/^Equip/, "Équiper"], [/^Target/, "Cibler"], [/^Negate/, "Annuler"], [/^Tribute/, "Sacrifier"], [/^Attach/, "Attacher"],
  [/^Detach/, "Détacher"], [/^Excavate/, "Excaver"], [/^Reveal/, "Révéler"], [/^Place/, "Placer"], [/^Change/, "Changer"], [/^Inflict/, "Infliger"],
  [/^Gain/, "Gagner"], [/^Increase/, "Augmenter"], [/^Reduce/, "Réduire"], [/^Decrease/, "Diminuer"], [/^Lower/, "Diminuer"], [/^Halve/, "Diviser par deux"],
  [/^Double/, "Doubler"], [/^Activate/, "Activer"], [/^Apply/, "Appliquer"], [/^Use/, "Utiliser"], [/^Copy/, "Copier"], [/^Move/, "Déplacer"],
  [/^Declare/, "Déclarer"], [/^Choose/, "Choisir"], [/^Select/, "Choisir"], [/^Pay/, "Payer"], [/^Flip/, "Retourner"], [/^Swap/, "Échanger"],
  [/^Attack/, "Attaquer"], [/^Recover/, "Récupérer"], [/^Skip/, "Passer"], [/^Treat/, "Traiter"], [/^Mill/, "Envoyer du Deck au Cimetière"],
].map((v) => [new RegExp((v[0] as RegExp).source + "\\b", "i"), v[1] as string] as [RegExp, string]);

/** Statistiques après Increase/Reduce/Change/Gain… */
const STATS: [RegExp, string][] = [
  [/^(?:its )?ATK and DEF|^(?:its )?ATK\/DEF/, "l'ATK et la DEF"], [/^this card's ATK/, "l'ATK de cette carte"], [/^this card's Level/, "le Niveau de cette carte"],
  [/^its ATK/, "son ATK"], [/^its DEF/, "sa DEF"], [/^its Level/, "son Niveau"], [/^ATK/, "l'ATK"], [/^DEF/, "la DEF"], [/^(?:the )?Level/i, "le Niveau"],
  [/^Rank/, "le Rang"], [/^LP/, "des LP"], [/^(?:battle )?position/i, "la position de combat"], [/^damage/, "les dégâts"],
];

const agree = (np: Np, word: string) => word + (np.fem ? "e" : "") + (np.plural ? "s" : "");

/** Groupe nominal en tête de `s` : [français, reste] ou null. */
function nounPhrase(s: string, q: string[]): [Np, string] | null {
  let m: RegExpMatchArray | null;
  const simple: [RegExp, Np][] = [
    [/^this card/, { fr: "cette carte", fem: true, plural: false }], [/^that card/, { fr: "cette carte", fem: true, plural: false }],
    [/^that monster/, { fr: "ce monstre", fem: false, plural: false }], [/^this monster/, { fr: "ce monstre", fem: false, plural: false }],
    [/^itself/, { fr: "cette carte", fem: true, plural: false }], [/^it\b/, { fr: "celle-ci", fem: true, plural: false }],
    [/^them\b/, { fr: "celles-ci", fem: true, plural: true }], [/^those cards/, { fr: "ces cartes", fem: true, plural: true }],
    [/^those monsters/, { fr: "ces monstres", fem: false, plural: true }], [/^the targets?/, { fr: "la cible", fem: true, plural: false }],
  ];
  for (const [re, np] of simple) if ((m = s.match(re))) return [np, s.slice(m[0].length).trimStart()];
  let rest = s;
  let count = "";
  let all = false;
  if ((m = rest.match(/^(\d+|up to \d+|a|an|another|all|any)\s+/))) {
    const c = m[1]!;
    if (c === "all") all = true;
    else count = c === "a" || c === "an" ? "un" : c === "another" ? "un autre" : c === "any" ? "n'importe quel" : c.replace("up to", "jusqu'à");
    rest = rest.slice(m[0].length);
  }
  const mods: string[] = [];
  let quoted = "";
  let lvl = "";
  for (;;) {
    if ((m = rest.match(/^(face-up|face-down)\s+/))) { mods.push(m[1] === "face-up" ? "face recto" : "face verso"); rest = rest.slice(m[0].length); continue; }
    if ((m = rest.match(/^Level (\d+) or (lower|higher)\s+/))) { lvl = `de Niveau ${m[1]} ou ${m[2] === "lower" ? "moins" : "plus"}`; rest = rest.slice(m[0].length); continue; }
    if ((m = rest.match(/^Level (\d+)\s+/))) { lvl = `de Niveau ${m[1]}`; rest = rest.slice(m[0].length); continue; }
    if ((m = rest.match(/^(DARK|LIGHT|WATER|FIRE|EARTH|WIND|DIVINE)\s+/))) { mods.push(ATTRIBUTES[m[1]!]!); rest = rest.slice(m[0].length); continue; }
    if ((m = rest.match(/^‹(\d+)›\s+/))) { quoted = q[Number(m[1])]!; rest = rest.slice(m[0].length); continue; }
    break;
  }
  let race = "";
  for (const r of Object.keys(RACES).sort((a, b) => b.length - a.length)) {
    if (rest.startsWith(r + " ") && /^(monsters?|Tuners?)\b/.test(rest.slice(r.length + 1))) { race = RACES[r]!; rest = rest.slice(r.length + 1); break; }
  }
  for (const [re, sing, plur, fem] of NOUNS) {
    if (!(m = rest.match(re))) continue;
    const plural = all || /s$/.test(m[0]) || (/^\d+$/.test(count) && Number(count) > 1) || /jusqu'à/.test(count);
    let head = plural ? plur : sing;
    if (race) head += " " + (plural ? race.split(" ").map((w) => (/[sx]$/.test(w) ? w : w + "s")).join(" ") : race);
    const parts = [head, ...mods.map((x) => (/^face/.test(x) ? x : x)), quoted, lvl].filter(Boolean);
    const det = all ? (fem ? "toutes les " : "tous les ") : count ? (count === "un" && fem ? "une " : count === "un autre" && fem ? "une autre " : count === "n'importe quel" && fem ? "n'importe quelle " : count + " ") : plural ? "des " : fem ? "une " : "un ";
    return [{ fr: det + parts.join(" "), fem, plural }, rest.slice(m[0].length).trimStart()];
  }
  // Un nom seul entre guillemets (« Ajouter "Polymerization" »).
  if (quoted && !mods.length && !lvl) return [{ fr: (count ? count + " " : "") + quoted, fem: true, plural: false }, rest];
  if ((m = s.match(/^‹(\d+)›/))) return [{ fr: q[Number(m[1])]!, fem: true, plural: false }, s.slice(m[0].length).trimStart()];
  return null;
}

/** Liste de lieux « hand or GY », « Deck, hand, or GY ». */
function locations(s: string): [string, string] | null {
  const out: string[] = [];
  let rest = s;
  for (;;) {
    const hit = LOCATIONS.find(([re]) => re.test(rest));
    if (!hit) return out.length ? [out.join(" ou "), rest] : null;
    out.push(hit[1]);
    rest = rest.replace(hit[0], "");
    const sep = rest.match(/^(?:,\s*or\s+|,\s*|\s+or\s+)/);
    if (!sep) return [out.length > 2 ? out.slice(0, -1).join(", ") + " ou " + out.at(-1) : out.join(" ou "), rest];
    rest = rest.slice(sep[0].length);
  }
}

const poss = (who: string | undefined, loc: string) => {
  const fem = loc === "main" || loc.startsWith("Zone");
  if (who === "your opponent's") return `${fem ? "la" : "le"} ${loc} de votre adversaire`.replace(/^le Extra/, "l'Extra");
  if (who === "your" || who === "you") return `votre ${loc}`;
  return `${fem ? "la" : "le"} ${loc}`.replace(/^le Extra/, "l'Extra");
};

/** Compléments après le groupe nominal ; null si l'un d'eux est inconnu. */
function complements(s: string, np: Np | null, q: string[]): string | null {
  const out: string[] = [];
  let rest = s.trim();
  let m: RegExpMatchArray | null;
  while (rest) {
    if ((m = rest.match(/^to your opponent\b(?!')/))) { out.push("à votre adversaire"); rest = rest.slice(m[0].length).trimStart(); continue; }
    if ((m = rest.match(/^to (destroy|banish|return|send|Special Summon|attach|equip|add)\b/i))) {
      const inf: Record<string, string> = { destroy: "détruire", banish: "bannir", return: "renvoyer", send: "envoyer", "special summon": "Invoquer Spécialement", attach: "attacher", equip: "équiper", add: "ajouter" };
      out.push("à " + inf[m[1]!.toLowerCase()]); rest = rest.slice(m[0].length).trimStart(); continue;
    }
    if ((m = rest.match(/^from (?:(your opponent's|your|the) )?/)) && LOCATIONS.some(([re]) => re.test(rest.slice(m![0].length)))) {
      const loc = locations(rest.slice(m[0].length));
      if (!loc) return null;
      out.push("depuis " + poss(m[1], loc[0]).replace(/^(votre|la|le) (.+) ou (.+)$/, "$1 $2 ou $3"));
      rest = loc[1].trimStart(); continue;
    }
    if ((m = rest.match(/^(?:to|into|in) (?:(your opponent's|your|the) )?/)) && /^(to|into|in) /.test(m[0]) && LOCATIONS.some(([re]) => re.test(rest.slice(m![0].length)))) {
      const loc = locations(rest.slice(m[0].length));
      if (!loc) return null;
      const place = poss(m[1], loc[0]);
      out.push(loc[0] === "Cimetière" && !m[1]?.startsWith("your") ? "au Cimetière"
        : /^main$/.test(loc[0]) ? "à " + place.replace(/^la main/, "la main") : /main|Deck|Zone/.test(loc[0]) ? "dans " + place : "sur " + place);
      rest = loc[1].trimStart(); continue;
    }
    if ((m = rest.match(/^on the field/))) { out.push("sur le Terrain"); rest = rest.slice(m[0].length).trimStart(); continue; }
    if ((m = rest.match(/^on (?:the )?top of (?:your|the) Deck/))) { out.push("sur le dessus du Deck"); rest = rest.slice(m[0].length).trimStart(); continue; }
    if ((m = rest.match(/^(?:at|on) the bottom of (?:your|the) Deck/))) { out.push("en dessous du Deck"); rest = rest.slice(m[0].length).trimStart(); continue; }
    if ((m = rest.match(/^your opponent controls/))) { out.push(np ? agree(np, "contrôlé") + " par votre adversaire" : "contrôlé par votre adversaire"); rest = rest.slice(m[0].length).trimStart(); continue; }
    if ((m = rest.match(/^you control/))) { out.push("que vous contrôlez"); rest = rest.slice(m[0].length).trimStart(); continue; }
    if ((m = rest.match(/^in (face-up |face-down )?(Defense|Attack) Position/))) {
      out.push(`en Position ${m[2] === "Defense" ? "de Défense" : "d'Attaque"}${m[1] ? (m[1].startsWith("face-up") ? " face recto" : " face verso") : ""}`);
      rest = rest.slice(m[0].length).trimStart(); continue;
    }
    if ((m = rest.match(/^as (?:an? )?(Xyz Material|Effect Monster|Normal Monster|Tuner|Equip Spell|Continuous Trap|Continuous Spell)/))) {
      const as: Record<string, string> = { "Xyz Material": "Matériel Xyz", "Effect Monster": "Monstre à Effet", "Normal Monster": "Monstre Normal", Tuner: "Syntoniseur", "Equip Spell": "Magie d'Équipement", "Continuous Trap": "Piège Continu", "Continuous Spell": "Magie Continue" };
      out.push("comme " + as[m[1]!]); rest = rest.slice(m[0].length).trimStart(); continue;
    }
    if ((m = rest.match(/^to (?:that|the) monster/))) { out.push("à ce monstre"); rest = rest.slice(m[0].length).trimStart(); continue; }
    if ((m = rest.match(/^to (\d+)\b/))) { out.push(`à ${m[1]}`); rest = rest.slice(m[0].length).trimStart(); continue; }
    if ((m = rest.match(/^by (\d+)\b/))) { out.push(`de ${m[1]}`); rest = rest.slice(m[0].length).trimStart(); continue; }
    if ((m = rest.match(/^instead\b/))) { out.push("à la place"); rest = rest.slice(m[0].length).trimStart(); continue; }
    if ((m = rest.match(/^this turn\b/))) { out.push("ce tour"); rest = rest.slice(m[0].length).trimStart(); continue; }
    if ((m = rest.match(/^face-(up|down)\b/))) { out.push(m[1] === "up" ? "face recto" : "face verso"); rest = rest.slice(m[0].length).trimStart(); continue; }
    if ((m = rest.match(/^(?:, )?except (.+)$/))) {
      const what = nounPhrase(m[1]!, q);
      const ex = /^‹\d+›$/.test(m[1]!) ? m[1]! : what && !what[1] ? what[0].fr.replace(/^des /, "les ") : null;
      if (!ex) return null;
      out.push("sauf " + ex); rest = ""; continue;
    }
    if ((m = rest.match(/^(?:, )?(and|or|then)(?: if you do,)? (.+)$/))) {
      const tail = sentence(m[2]!, q);
      if (tail === null) return null;
      out.push((m[1] === "and" ? "et " : m[1] === "or" ? "ou " : "puis ") + (/^Invoquer/.test(tail) ? tail : tail[0]!.toLowerCase() + tail.slice(1))); rest = ""; continue;
    }
    return null;
  }
  return out.join(" ");
}

/** Phrase « verbe [groupe nominal] [compléments] » ; null si non reconnue. */
function sentence(s: string, q: string[]): string | null {
  let m: RegExpMatchArray | null;
  if ((m = s.match(/^Affected by (‹\d+›): cannot (.+)$/))) {
    const inner = sentence(m[2]!, q);
    return inner === null ? null : `Affecté par ${m[1]} : ne peut pas ${/^Invoquer/.test(inner) ? inner : inner[0]!.toLowerCase() + inner.slice(1)}`;
  }
  const verb = VERBS.find(([re]) => re.test(s));
  if (!verb) return null;
  let rest = s.replace(verb[0], "").trimStart();
  if (!rest) return verb[1];
  // Statistiques : « Increase ATK by 500 », « Reduce its Level by 1 ».
  if (/^(Augmenter|Réduire|Diminuer|Changer|Gagner|Diviser par deux|Doubler|Perdre)/.test(verb[1])) {
    const st = STATS.find(([re]) => re.test(rest));
    if (st) {
      const tail = complements(rest.replace(st[0], ""), null, q);
      if (tail !== null) return [verb[1] === "Diviser par deux" ? "Diviser" : verb[1], st[1], verb[1] === "Diviser par deux" ? "par deux" : "", tail].filter(Boolean).join(" ");
    }
  }
  if (verb[1] === "Infliger" && (m = rest.match(/^(\d+ )?damage/))) {
    const tail = complements(rest.slice(m[0].length), null, q);
    return tail === null ? null : ["Infliger", m[1] ? `${m[1].trim()} points de dégâts` : "des dégâts", tail].filter(Boolean).join(" ");
  }
  if (verb[1] === "Piocher" && (m = rest.match(/^(\d+) cards?/))) {
    const tail = complements(rest.slice(m[0].length), null, q);
    return tail === null ? null : ["Piocher", `${m[1]} carte${Number(m[1]) > 1 ? "s" : ""}`, tail].filter(Boolean).join(" ");
  }
  if (verb[1] === "Payer" && (m = rest.match(/^(\d+) LP/))) return `Payer ${m[1]} LP`;
  const np = nounPhrase(rest, q);
  if (!np) {
    const tail = complements(rest, null, q);
    return tail === null ? null : `${verb[1]} ${tail}`;
  }
  const tail = complements(np[1], np[0], q);
  if (tail === null) return null;
  const obj = np[0].fr;
  // Pronom (« Special Summon it » → « l'Invoquer Spécialement »).
  if (obj === "celle-ci" || obj === "celles-ci") {
    // « Special Summon it » → « L'Invoquer Spécialement », « Set it » → « La poser ».
    const v = /^Invoquer/.test(verb[1]) ? verb[1] : verb[1].charAt(0).toLowerCase() + verb[1].slice(1);
    const pron = obj === "celles-ci" ? "Les " : /^[aeiouéèêhI]/i.test(v) ? "L'" : "La ";
    return [pron + v, tail].filter(Boolean).join(" ");
  }
  return [verb[1], obj, tail].filter(Boolean).join(" ");
}

/** Mots français que produit ce module : une traduction ne doit contenir qu'eux (sinon : anglais). */
let vocab: Set<string> | null = null;
function frenchVocab(): Set<string> {
  if (vocab) return vocab;
  const all = [
    ...Object.values(EXACT), ...VERBS.map((v) => v[1]), ...NOUNS.flatMap((n) => [n[1], n[2]]), ...STATS.map((s) => s[1]),
    ...Object.values(ATTRIBUTES), ...Object.values(RACES), ...Object.values(RACES).map((r) => r + "s"), ...LOCATIONS.map((l) => l[1]),
    "depuis votre le la l' de du des sur dans au à et ou puis sauf ce cette ces celle-ci celles-ci que vous contrôlez contrôlé contrôlée contrôlés contrôlées par adversaire",
    "Position Défense d'Attaque face recto verso comme Matériel tous toutes les un une autre jusqu'à n'importe quel quelle Niveau moins plus Affecté ne peut pas",
    "points dégâts carte cartes dessus dessous place tour son sa L' Les Diviser deux",
  ];
  vocab = new Set(all.join(" ").split(/[\s'()/,:?]+/).filter(Boolean).map((w) => w.toLowerCase()));
  return vocab;
}

function onlyFrench(text: string): boolean {
  const words = text.replace(/‹\d+›/g, " ").split(/[\s'()/,:?.]+/).filter(Boolean);
  const v = frenchVocab();
  return words.every((w) => v.has(w.toLowerCase()) || /^\d+$/.test(w) || /^[A-Z0-9-]+$/.test(w) || /^l$|^d$|^n$/.test(w.toLowerCase()));
}

const cache = new Map<string, string>();

/** Texte d'effet en français (ou l'original si on ne sait pas le traduire entièrement). */
export function effectToFrench(text: string, frenchName: FrenchName): string {
  if (!text) return text;
  const hit = cache.get(text);
  if (hit !== undefined) return hit;
  // Codes d'extension (« RIRA-JP »…) et textes vides de sens : tels quels.
  let out = text;
  const q: string[] = [];
  const names: string[] = [];
  let body = text.trim().replace(/"([^"]+)"/g, (_, name: string) => {
    names.push(name);
    const fr = frenchName(name);
    q.push(`« ${fr ?? name} »`);
    return `‹${q.length - 1}›`;
  }).replace(/\bGraveyard\b/g, "GY");
  const question = body.endsWith("?");
  if (question) body = body.slice(0, -1).trimEnd();
  // Table : noms remplacés par ‹X›.
  const generic = body.replace(/‹\d+›/g, "‹X›") + (question ? "?" : "");
  let fr: string | null = null;
  if (EXACT[generic] !== undefined && (generic.match(/‹X›/g) ?? []).length <= 1) {
    fr = EXACT[generic]!.replace("‹X›", q[0] ?? "");
  } else {
    const s = sentence(body, q);
    if (s !== null) fr = s + (question ? " ?" : "");
  }
  if (fr !== null && onlyFrench(fr.replace(/«[^»]*»/g, " "))) out = fr.replace(/‹(\d+)›/g, (_, i: string) => q[Number(i)] ?? "");
  cache.set(text, out);
  return out;
}

const SMALL = new Set(["de", "du", "des", "la", "le", "les", "l", "d", "et", "-", "à", "au", "aux", "en", "un", "une", "avec", "pour", "sur", "dans", "par"]);

/**
 * Nom français d'un archétype (« HERO » → « HÉROS ») déduit des noms de cartes : la suite de mots
 * qu'ont en commun la plupart des noms français des cartes dont le nom anglais contient l'archétype.
 */
export function archetypeFrench(archetype: string, cards: Iterable<[en: string, fr: string]>): string | undefined {
  const esc = archetype.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const re = new RegExp(`(^|[\\s"(-])${esc}($|[\\s",:)-])`);
  const counts = new Map<string, number>();
  let n = 0;
  for (const [en, fr] of cards) {
    if (!re.test(en) || en === fr) continue;
    n++;
    const words = fr.split(/\s+/);
    const seen = new Set<string>();
    for (let i = 0; i < words.length; i++) {
      for (let k = 1; k <= 4 && i + k <= words.length; k++) {
        const gram = words.slice(i, i + k);
        if (SMALL.has(gram[0]!.toLowerCase()) || SMALL.has(gram.at(-1)!.toLowerCase())) continue;
        seen.add(gram.join(" ").replace(/[,:]$/, ""));
      }
    }
    for (const g of seen) counts.set(g, (counts.get(g) ?? 0) + 1);
  }
  if (n < 2) return undefined;
  let best: string | undefined;
  let score = 0;
  for (const [g, c] of counts) {
    if (c < Math.max(2, n * 0.6)) continue;
    const s = c * 10 + g.split(" ").length;
    if (s > score) { score = s; best = g; }
  }
  return best;
}
