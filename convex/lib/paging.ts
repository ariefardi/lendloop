import type { PaginationOptions, PaginationResult } from "convex/server";
import { ConvexError } from "convex/values";

const MAX_ROWS = 100;

/**
 * Runs a paged query and maps its rows. Page options come from the browser, so
 * numItems is capped. Convex ignores numItems when endCursor is set, which its
 * client needs to keep live pages free of gaps, so an oversized range is refused
 * before `map` reads more for every row. The app's own pages stay far below this.
 */
export async function paged<Row, Out>(
  query: { paginate(opts: PaginationOptions): Promise<PaginationResult<Row>> },
  opts: PaginationOptions,
  map: (row: Row) => Promise<Out>,
) {
  const result = await query.paginate({ ...opts, numItems: Math.min(opts.numItems, MAX_ROWS) });
  if (result.page.length > MAX_ROWS) throw new ConvexError("That page is too large.");
  return { ...result, page: await Promise.all(result.page.map(map)) };
}
