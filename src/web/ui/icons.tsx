/** Icônes (Lucide) : réglage commun et icônes des actions de carte. */
import { ArrowLeftRight, EyeOff, Sparkles, Star, Swords, Zap, type LucideIcon, type LucideProps } from "lucide-react";

/** Taille et trait par défaut des icônes dans les boutons. */
export const ICON: LucideProps = { size: 16, strokeWidth: 2.2, "aria-hidden": true };

/** Icône d'une action de carte, d'après son libellé (Invoquer, Poser, Activer, Attaquer…). */
export function actionIcon(label: string): LucideIcon | null {
  if (label.startsWith("Invocation Spéciale")) return Star;
  if (label.startsWith("Invoquer")) return Sparkles;
  if (label.startsWith("Poser")) return EyeOff;
  if (label.startsWith("Changer de position")) return ArrowLeftRight;
  if (label.startsWith("Attaquer")) return Swords;
  if (label.startsWith("Activer")) return Zap;
  return null;
}

export function ActionLabel({ label }: { label: string }) {
  const Icon = actionIcon(label);
  return <>{Icon && <Icon {...ICON} />}{label}</>;
}
