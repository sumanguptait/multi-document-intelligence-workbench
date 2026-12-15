import { v4 as uuidv4 } from 'uuid';
import type { DocumentChunkRecord, ExtractedFactRecord, FactCategory } from '@workbench/shared';

type RawFact = Omit<ExtractedFactRecord, 'documentId' | 'documentName'>;

function normalizeWhitespace(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}

function normalizeTextValue(value: string): string {
  return normalizeWhitespace(value)
    .toLowerCase()
    .replace(/[.,;:'"()]/g, '')
    .replace(/\b(pty\s+ltd|pty\.?\s*ltd\.?|ltd|inc|llc|corp|corporation)\b/g, (m) =>
      m.replace(/\./g, '').replace(/\s+/g, ' '),
    )
    .trim();
}

export function normalizeCurrencyValue(raw: string): string {
  const cleaned = raw.replace(/,/g, '').trim();
  const match = cleaned.match(/^([A-Z]{3}|\$|€|£)?\s*(-?\d+(?:\.\d+)?)\s*([KMB])?$/i);
  if (!match) return normalizeTextValue(raw);

  const num = Number(match[2]);
  if (Number.isNaN(num)) return normalizeTextValue(raw);

  const suffix = (match[3] ?? '').toUpperCase();
  const multiplier = suffix === 'K' ? 1_000 : suffix === 'M' ? 1_000_000 : suffix === 'B' ? 1_000_000_000 : 1;
  return String(Math.round(num * multiplier * 100) / 100);
}

function normalizeDateValue(raw: string): string {
  const isoMatch = raw.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (isoMatch) return raw;

  const parsed = Date.parse(raw);
  if (!Number.isNaN(parsed)) {
    return new Date(parsed).toISOString().slice(0, 10);
  }
  return normalizeTextValue(raw);
}

interface LabeledRule {
  category: FactCategory;
  label: string;
  keyPattern: RegExp;
  normalizer?: (val: string) => string;
  confidence: number;
}

const LABELED_RULES: LabeledRule[] = [
  {
    category: 'entity',
    label: 'Company / Legal Name',
    keyPattern: /^(?:company\s*name|legal\s*name|entity\s*name|applicant(?:\s*company)?|organisation|organization|vendor|borrower)\s*[:\-]\s*(.+)$/i,
    normalizer: normalizeTextValue,
    confidence: 0.95,
  },
  {
    category: 'identifier',
    label: 'Registration / Tax ID',
    keyPattern: /^(?:registration\s*(?:no|number|id)|abn|acn|ein|tax\s*id|company\s*reg(?:istration)?(?:\s*no)?|gst\s*(?:no|number))\s*[:\-]\s*(.+)$/i,
    normalizer: (v) => v.replace(/[\s\-]/g, '').toUpperCase(),
    confidence: 0.95,
  },
  {
    category: 'identifier',
    label: 'Licence / Permit Number',
    keyPattern: /^(?:licen[cs]e\s*(?:no|number|id)|permit\s*(?:no|number|id)|afsl|acl)\s*[:\-]\s*(.+)$/i,
    normalizer: (v) => v.replace(/[\s\-]/g, '').toUpperCase(),
    confidence: 0.95,
  },
  {
    category: 'address',
    label: 'Registered Address',
    keyPattern: /^(?:registered\s*(?:office\s*)?address|business\s*address|principal\s*(?:place\s*of\s*business|address)|address|headquarters)\s*[:\-]\s*(.+)$/i,
    normalizer: normalizeTextValue,
    confidence: 0.92,
  },
  {
    category: 'contact',
    label: 'Primary Contact / Director',
    keyPattern: /^(?:director|authorised\s*signatory|authorized\s*signatory|contact\s*person|ceo|cfo|signatory)\s*[:\-]\s*(.+)$/i,
    normalizer: normalizeTextValue,
    confidence: 0.9,
  },
  {
    category: 'financial',
    label: 'Annual Revenue',
    keyPattern: /^(?:annual\s*revenue|total\s*revenue|gross\s*revenue|declared\s*revenue|fy\d*\s*revenue|revenue)\s*[:\-]\s*(.+)$/i,
    normalizer: normalizeCurrencyValue,
    confidence: 0.94,
  },
  {
    category: 'financial',
    label: 'Net Profit / Income',
    keyPattern: /^(?:net\s*profit|net\s*income|profit\s*after\s*tax|ebitda|operating\s*profit)\s*[:\-]\s*(.+)$/i,
    normalizer: normalizeCurrencyValue,
    confidence: 0.92,
  },
  {
    category: 'financial',
    label: 'Total Assets',
    keyPattern: /^(?:total\s*assets|cash\s*(?:and\s*equivalents|balance)|requested\s*(?:loan|facility)\s*amount|facility\s*amount|contract\s*value|loan\s*amount)\s*[:\-]\s*(.+)$/i,
    normalizer: normalizeCurrencyValue,
    confidence: 0.9,
  },
  {
    category: 'financial',
    label: 'Total Liabilities',
    keyPattern: /^(?:total\s*liabilities|total\s*debt|outstanding\s*debt)\s*[:\-]\s*(.+)$/i,
    normalizer: normalizeCurrencyValue,
    confidence: 0.9,
  },
  {
    category: 'date',
    label: 'Key Date',
    keyPattern: /^(?:effective\s*date|expiry\s*date|expiration\s*date|incorporation\s*date|date\s*of\s*incorporation|application\s*date|filing\s*date|statement\s*date|report\s*date|due\s*date|maturity\s*date|issue\s*date)\s*[:\-]\s*(.+)$/i,
    normalizer: normalizeDateValue,
    confidence: 0.93,
  },
];

const CURRENCY_REGEX = /(?:(?:USD|AUD|EUR|GBP|CAD|SGD|INR)\s*)?(?:[$€£])\s*-?\d[\d,]*(?:\.\d{1,2})?(?:\s*[KMB])?|\b(?:USD|AUD|EUR|GBP)\s*-?\d[\d,]*(?:\.\d{1,2})?(?:\s*[KMB])?/gi;
const ISO_OR_NAMED_DATE_REGEX = /\b(?:\d{4}-\d{2}-\d{2}|\d{1,2}\/\d{1,2}\/\d{4}|(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+\d{1,2},?\s+\d{4})\b/gi;
const EMAIL_REGEX = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g;
const OBLIGATION_REGEX = /\b(?:must|shall|required\s+to|obligated\s+to|covenant(?:s)?\s+to|agrees?\s+to|within\s+\d+\s+(?:business\s+)?days)\b/i;

function extractCsvRowFacts(line: string, locationLabel: string, out: RawFact[]): void {
  const rowMatch = line.match(/^\[Row\s+(\d+)\]\s*(.+)$/);
  if (!rowMatch) return;
  const rowLabel = `Row ${rowMatch[1]}`;
  const pairs = rowMatch[2]!.split('|').map((s) => s.trim());

  for (const pair of pairs) {
    const colonIdx = pair.indexOf(':');
    if (colonIdx <= 0) continue;
    const key = pair.slice(0, colonIdx).trim();
    const val = pair.slice(colonIdx + 1).trim();
    if (!val) continue;

    const lowerKey = key.toLowerCase();
    let category: FactCategory = 'metric';
    let normalized = normalizeTextValue(val);

    if (/revenue|profit|ebitda|asset|liabilit|cash|debt|amount|balance|salary|expense|cost|tax|price|total/.test(lowerKey)) {
      category = 'financial';
      normalized = normalizeCurrencyValue(val);
    } else if (/date|period|quarter|year|expiry|effective/.test(lowerKey)) {
      category = 'date';
      normalized = normalizeDateValue(val);
    } else if (/company|entity|name|vendor|client|applicant|borrower/.test(lowerKey)) {
      category = 'entity';
    } else if (/licen[cs]e|abn|acn|ein|id|reg|number/.test(lowerKey)) {
      category = 'identifier';
      normalized = val.replace(/[\s\-]/g, '').toUpperCase();
    } else if (/address|city|location|office/.test(lowerKey)) {
      category = 'address';
    }

    out.push({
      id: uuidv4(),
      category,
      label: key,
      value: val,
      normalizedValue: normalized,
      locationLabel: `${locationLabel} (${rowLabel})`,
      rawSnippet: line.slice(0, 240),
      confidence: 0.96,
    });
  }
}

/**
 * Deterministically extracts structured facts directly from parsed document chunks
 * before any AI interpretation runs, keeping facts verifiable and pinned to snippets.
 */
export function extractDeterministicFacts(
  chunks: Array<Omit<DocumentChunkRecord, 'documentId'>>,
  format: string,
): RawFact[] {
  const facts: RawFact[] = [];
  const dedup = new Set<string>();

  const pushFact = (fact: RawFact) => {
    const key = `${fact.category}|${fact.label.toLowerCase()}|${fact.normalizedValue}|${fact.locationLabel}`;
    if (dedup.has(key)) return;
    dedup.add(key);
    facts.push(fact);
  };

  for (const chunk of chunks) {
    const lines = chunk.content.split('\n');

    for (const rawLine of lines) {
      const line = normalizeWhitespace(rawLine);
      if (!line) continue;

      if (format === 'csv' && line.startsWith('[Row ')) {
        const csvFacts: RawFact[] = [];
        extractCsvRowFacts(line, chunk.locationLabel, csvFacts);
        csvFacts.forEach(pushFact);
        continue;
      }

      // 1. Explicit Key: Value rules
      let matchedLabeled = false;
      for (const rule of LABELED_RULES) {
        const match = line.match(rule.keyPattern);
        if (match && match[1]) {
          const val = normalizeWhitespace(match[1]);
          if (val.length > 0 && val.length <= 220) {
            const labelPrefix = line.slice(0, line.indexOf(match[1])).replace(/[:\-]\s*$/, '').trim();
            const finalLabel = rule.category === 'date' || rule.category === 'financial'
              ? labelPrefix || rule.label
              : rule.label;

            pushFact({
              id: uuidv4(),
              category: rule.category,
              label: finalLabel,
              value: val,
              normalizedValue: rule.normalizer ? rule.normalizer(val) : normalizeTextValue(val),
              locationLabel: chunk.locationLabel,
              rawSnippet: line.slice(0, 240),
              confidence: rule.confidence,
            });
            matchedLabeled = true;
            break;
          }
        }
      }

      // 2. Inline financial figures on unstructured prose lines
      if (!matchedLabeled) {
        const currencyMatches = line.match(CURRENCY_REGEX);
        if (currencyMatches) {
          for (const amount of currencyMatches.slice(0, 3)) {
            const contextLabel = line
              .split(amount)[0]
              ?.replace(/[:\-–—]\s*$/, '')
              .trim()
              .split(/\s+/)
              .slice(-5)
              .join(' ');
            pushFact({
              id: uuidv4(),
              category: 'financial',
              label: contextLabel && contextLabel.length > 2 ? contextLabel : 'Financial Figure',
              value: amount.trim(),
              normalizedValue: normalizeCurrencyValue(amount),
              locationLabel: chunk.locationLabel,
              rawSnippet: line.slice(0, 240),
              confidence: 0.78,
            });
          }
        }

        const dateMatches = line.match(ISO_OR_NAMED_DATE_REGEX);
        if (dateMatches) {
          for (const dt of dateMatches.slice(0, 2)) {
            pushFact({
              id: uuidv4(),
              category: 'date',
              label: 'Referenced Date',
              value: dt.trim(),
              normalizedValue: normalizeDateValue(dt.trim()),
              locationLabel: chunk.locationLabel,
              rawSnippet: line.slice(0, 240),
              confidence: 0.76,
            });
          }
        }
      }

      // 3. Emails
      const emails = line.match(EMAIL_REGEX);
      if (emails) {
        for (const email of emails) {
          pushFact({
            id: uuidv4(),
            category: 'contact',
            label: 'Email Address',
            value: email,
            normalizedValue: email.toLowerCase(),
            locationLabel: chunk.locationLabel,
            rawSnippet: line.slice(0, 240),
            confidence: 0.94,
          });
        }
      }

      // 4. Obligations / Covenants
      if (OBLIGATION_REGEX.test(line) && line.length >= 20 && line.length <= 320) {
        pushFact({
          id: uuidv4(),
          category: 'obligation',
          label: 'Obligation / Covenant',
          value: line,
          normalizedValue: normalizeTextValue(line),
          locationLabel: chunk.locationLabel,
          rawSnippet: line,
          confidence: 0.85,
        });
      }
    }
  }

  return facts;
}
