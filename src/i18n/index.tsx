import React from "react";
import { useSettings } from "../context/SettingsContext";
import { enUS } from "./messages/en-US";
import { ptBR } from "./messages/pt-BR";
import type { SupportedLocale } from "./translations";
import { devWarn } from "../utils/devLog";

// Use enUS as the canonical type for translation structure (keys must match)
type Messages = typeof enUS;

type Join<P extends string, K extends string> = P extends "" ? K : `${P}.${K}`;

type NestedKeys<T, P extends string = ""> = T extends string
  ? P
  : {
      [K in Extract<keyof T, string>]: NestedKeys<T[K], Join<P, K>>;
    }[Extract<keyof T, string>];

export type MessageKey = Exclude<NestedKeys<Messages>, "">;

export type TranslationParams = Record<string, string | number>;

const flattenMessages = (
  source: Record<string, unknown>,
  target: Map<string, string>,
  prefix = "",
): void => {
  for (const key of Object.keys(source)) {
    const value = source[key];
    const fullKey = prefix ? `${prefix}.${key}` : key;
    if (typeof value === "string") {
      target.set(fullKey, value);
    } else if (value && typeof value === "object") {
      flattenMessages(value as Record<string, unknown>, target, fullKey);
    }
  }
};

const buildFlatDictionary = (messages: Messages): Map<string, string> => {
  const flat = new Map<string, string>();
  flattenMessages(messages as unknown as Record<string, unknown>, flat);
  return flat;
};

const flatDictionaries: Record<SupportedLocale, Map<string, string>> = {
  "en-US": buildFlatDictionary(enUS),
  "pt-BR": buildFlatDictionary(ptBR as unknown as Messages),
};
const fallbackFlatDictionary = flatDictionaries["en-US"];

const formatMessage = (message: string, params?: TranslationParams): string => {
  if (!params) {
    return message;
  }

  return message.replace(/\{\{(.*?)\}\}/g, (_, token) => {
    const value = params[token.trim()];
    return value !== undefined ? String(value) : "";
  });
};

type I18nValue = {
  locale: SupportedLocale;
  t: (key: MessageKey, params?: TranslationParams) => string;
};

const createTranslateFn = (
  locale: SupportedLocale,
  warnOnMissing: boolean,
): I18nValue["t"] => {
  const dictionary = flatDictionaries[locale] ?? fallbackFlatDictionary;
  return (key: MessageKey, params?: TranslationParams) => {
    const message = dictionary.get(key) ?? fallbackFlatDictionary.get(key);
    if (typeof message !== "string") {
      if (warnOnMissing) {
        devWarn(`[i18n] Missing translation for key: ${key}`);
      }
      return key;
    }
    return formatMessage(message, params);
  };
};

// Module-scoped cached context values per locale: keeps `t` identity stable
// across renders (preventing SafeMarkdown/AstRenderer rebuilds) and stops
// non-locale SettingsContext updates from cascading re-renders to every
// `useTranslation()` consumer via Object.is(prev, next) bailout.
const cachedI18nValues: Record<SupportedLocale, I18nValue> = {
  "en-US": { locale: "en-US", t: createTranslateFn("en-US", true) },
  "pt-BR": { locale: "pt-BR", t: createTranslateFn("pt-BR", true) },
};

const cachedTranslators: Record<SupportedLocale, I18nValue["t"]> = {
  "en-US": createTranslateFn("en-US", false),
  "pt-BR": createTranslateFn("pt-BR", false),
};

const I18nContext = React.createContext<I18nValue | undefined>(undefined);

export const I18nProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const { locale } = useSettings();
  const value = cachedI18nValues[locale] ?? cachedI18nValues["en-US"];

  return <I18nContext value={value}>{children}</I18nContext>;
};

export const useI18n = () => {
  const context = React.use(I18nContext);
  if (!context) {
    throw new Error("useI18n must be used within an I18nProvider");
  }
  return context;
};

export const useTranslation = () => useI18n();

export const createTranslator = (locale: SupportedLocale) =>
  cachedTranslators[locale] ?? cachedTranslators["en-US"];
