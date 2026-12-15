import { parse } from 'csv-parse/sync';
import type { DocumentExtractor, ExtractedSection, ExtractorResult } from './types.js';

/**
 * Parses CSV files into structured row-level sections with `[Row N]` provenance
 * and computes deterministic column statistics for numeric fields.
 */
export class CsvExtractor implements DocumentExtractor {
  readonly format = 'csv' as const;

  async extract(buffer: Buffer): Promise<ExtractorResult> {
    const raw = buffer.toString('utf-8').replace(/^\uFEFF/, '').trim();
    if (!raw) {
      return {
        ok: false,
        errorCode: 'EMPTY_CSV',
        errorMessage: 'CSV file contains no rows or headers.',
      };
    }

    try {
      const records = parse(raw, {
        columns: true,
        skip_empty_lines: true,
        trim: true,
        relax_column_count: true,
      }) as Array<Record<string, string>>;

      if (records.length === 0) {
        return {
          ok: false,
          errorCode: 'EMPTY_CSV_ROWS',
          errorMessage: 'CSV header was found, but there are 0 data rows.',
        };
      }

      const headers = Object.keys(records[0] ?? {});
      if (headers.length === 0) {
        return {
          ok: false,
          errorCode: 'INVALID_CSV_HEADERS',
          errorMessage: 'CSV contains no recognizable column headers.',
        };
      }

      // Compute deterministic numeric summary per column
      const numericSummaries: Record<string, { count: number; sum: number; min: number; max: number }> = {};
      for (const header of headers) {
        const values: number[] = [];
        for (const row of records) {
          const cell = (row[header] ?? '').replace(/[$,\s]/g, '');
          if (cell.length > 0 && /^-?\d+(\.\d+)?$/.test(cell)) {
            values.push(Number(cell));
          }
        }
        if (values.length > 0) {
          numericSummaries[header] = {
            count: values.length,
            sum: Number(values.reduce((acc, v) => acc + v, 0).toFixed(2)),
            min: Math.min(...values),
            max: Math.max(...values),
          };
        }
      }

      // Group rows into bounded batches so large CSVs retain exact row ranges
      const rowsPerSection = 25;
      const sections: ExtractedSection[] = [];
      for (let i = 0; i < records.length; i += rowsPerSection) {
        const batch = records.slice(i, i + rowsPerSection);
        const startRow = i + 1;
        const endRow = i + batch.length;
        const lines = batch.map((row, offset) => {
          const rowNum = startRow + offset;
          const pairs = headers
            .map((h) => `${h}: ${row[h] ?? ''}`)
            .join(' | ');
          return `[Row ${rowNum}] ${pairs}`;
        });

        sections.push({
          locationLabel: startRow === endRow ? `Row ${startRow}` : `Rows ${startRow}-${endRow}`,
          text: `Columns: ${headers.join(', ')}\n${lines.join('\n')}`,
        });
      }

      return {
        ok: true,
        format: 'csv',
        pageCount: null,
        sections,
        metadata: {
          headers,
          rowCount: records.length,
          numericSummaries,
        },
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return {
        ok: false,
        errorCode: 'CSV_PARSE_ERROR',
        errorMessage: `Malformed CSV content: ${message}`,
      };
    }
  }
}
