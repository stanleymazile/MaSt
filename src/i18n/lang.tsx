import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { chargerLangue } from "./contenu";
import { UI } from "./ui";

export type Lang = "fr" | "en" | "es" | "pt" | "de" | "it" | "ht";

export const LANGS: { code: Lang; label: string; court: string }[] = [
  { code: "fr", label: "Français", court: "FR" },
  { code: "en", label: "English", court: "EN" },
  { code: "es", label: "Español", court: "ES" },
  { code: "pt", label: "Português", court: "PT" },
  { code: "de", label: "Deutsch", court: "DE" },
  { code: "it", label: "Italiano", court: "IT" },
  { code: "ht", label: "Kreyòl ayisyen", court: "HT" },
];

export const LOCALES: Record<Lang, string> = {
  fr: "fr-FR",
  en: "en-GB",
  es: "es-ES",
  pt: "pt-PT",
  de: "de-DE",
  it: "it-IT",
  ht: "ht-HT",
};

interface ContexteLang {
  lang: Lang;
  setLang: (l: Lang) => void;
  t: (cle: string, vars?: Record<string, string | number>) => string;
  /** Incrémenté quand les traductions de contenu de la langue active finissent de se charger (déclenche le réaffichage traduit). */
  version: number;
}

const Ctx = createContext<ContexteLang | null>(null);

function langueInitiale(): Lang {
  try {
    // Une URL préfixée par la langue (/en/…, /es/…, /ht/…) impose la langue de la page.
    const m = window.location.pathname.match(/^\/(en|es|pt|de|it|ht)(\/|$)/);
    if (m) return m[1] as Lang;
    const s = window.localStorage.getItem("mast-lang");
    if (s && LANGS.some((l) => l.code === s)) return s as Lang;
  } catch {
    /* stockage indisponible */
  }
  return "fr";
}

export function LangProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(langueInitiale);
  const [version, setVersion] = useState(0);

  // Charge les traductions de contenu de la langue choisie (morceau séparé),
  // puis force un réaffichage : en attendant, le français est affiché.
  useEffect(() => {
    if (lang === "fr") return;
    let vivant = true;
    chargerLangue(lang).then(() => {
      if (vivant) setVersion((v) => v + 1);
    });
    return () => {
      vivant = false;
    };
  }, [lang]);

  useEffect(() => {
    try {
      window.localStorage.setItem("mast-lang", lang);
    } catch {
      /* stockage indisponible */
    }
    document.documentElement.lang = lang;
  }, [lang]);

  const t = (cle: string, vars?: Record<string, string | number>): string => {
    let s = UI[lang]?.[cle] ?? UI.fr[cle] ?? cle;
    if (vars) {
      for (const [k, v] of Object.entries(vars)) {
        s = s.split(`{${k}}`).join(String(v));
      }
    }
    return s;
  };

  return <Ctx.Provider value={{ lang, setLang: setLangState, t, version }}>{children}</Ctx.Provider>;
}

export function useLang(): ContexteLang {
  const c = useContext(Ctx);
  if (!c) throw new Error("useLang doit être utilisé dans <LangProvider>");
  return c;
}
