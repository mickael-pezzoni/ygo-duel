/**
 * Scripts Lua préchargés en mémoire : le scriptReader du moteur est une simple
 * lecture de Map, donc synchrone et indépendante du système de fichiers
 * (dans le navigateur, la Map sera remplie depuis un zip/IndexedDB).
 */
export class ScriptStore {
  private readonly scripts = new Map<string, string>();

  /** Ajoute un script. Le premier ajouté pour un nom donné est prioritaire. */
  add(name: string, source: string): void {
    const key = baseName(name);
    if (!this.scripts.has(key)) this.scripts.set(key, source);
  }

  has(name: string): boolean {
    return this.scripts.has(baseName(name));
  }

  get size(): number {
    return this.scripts.size;
  }

  /** scriptReader synchrone attendu par le moteur. */
  readonly scriptReader = (name: string): string | null => this.scripts.get(baseName(name)) ?? null;
}

function baseName(path: string): string {
  return path.slice(Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\")) + 1);
}
