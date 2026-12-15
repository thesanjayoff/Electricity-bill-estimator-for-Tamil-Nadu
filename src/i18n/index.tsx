import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import en from './en.json';
import ta from './ta.json';

export type Locale = 'en' | 'ta';

type NestedDict = { [key: string]: string | NestedDict };
const dictionaries: Record<Locale, NestedDict> = { en, ta };

function resolvePath(dict: NestedDict, key: string): string {
  const parts = key.split('.');
  let current: string | NestedDict | undefined = dict;
  for (const part of parts) {
    if (typeof current !== 'object' || current === null) return key;
    current = current[part];
  }
  return typeof current === 'string' ? current : key;
}

export function translate(
  locale: Locale,
  key: string,
  vars?: Record<string, string | number>
): string {
  let template = resolvePath(dictionaries[locale], key);
  if (template === key && locale !== 'en') {
    template = resolvePath(dictionaries.en, key);
  }
  if (!vars) return template;
  return template.replace(/\{\{(\w+)\}\}/g, (_, k: string) =>
    vars[k] !== undefined ? String(vars[k]) : `{{${k}}}`
  );
}

interface I18nContextValue {
  locale: Locale;
  setLocale: (loc: Locale) => void;
  toggleLocale: () => void;
  t: (key: string, vars?: Record<string, string | number>) => string;
}

const I18nContext = createContext<I18nContextValue | null>(null);

export function I18nProvider({
  children,
  initialLocale = 'en',
}: {
  children: React.ReactNode;
  initialLocale?: Locale;
}) {
  const [locale, setLocale] = useState<Locale>(initialLocale);

  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);

  const toggleLocale = useCallback(() => {
    setLocale((prev) => (prev === 'en' ? 'ta' : 'en'));
  }, []);

  const t = useCallback(
    (key: string, vars?: Record<string, string | number>) => translate(locale, key, vars),
    [locale]
  );

  return (
    <I18nContext.Provider value={{ locale, setLocale, toggleLocale, t }}>
      {children}
    </I18nContext.Provider>
  );
}

export function useI18n(): I18nContextValue {
  const ctx = useContext(I18nContext);
  if (!ctx) {
    return {
      locale: 'en',
      setLocale: () => undefined,
      toggleLocale: () => undefined,
      t: (key, vars) => translate('en', key, vars),
    };
  }
  return ctx;
}
