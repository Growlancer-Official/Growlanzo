/**
 * Types for `scripts/project-map.mjs` (plain ESM, outside the `src` tsconfig
 * include). Kept next to the script so the drift test can import it with full
 * type safety.
 */
export declare function buildProjectMap(): string;
export declare function extractProjectMap(doc: string): string;
export declare const MASTER_DOC_PATH: string;
