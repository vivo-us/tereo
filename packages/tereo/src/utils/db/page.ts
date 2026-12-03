/** One page of a keyset-paged list, as `pageWindow` reads it. */
export interface PageArgs<Where> {
  take: number;
  orderBy: Array<Record<string, "asc" | "desc">>;
  /** The list's filters and the cursor's keyset clause. */
  where?: Where;
  /** The window's `countWhere`: set only when the caller asked for a total. */
  countWhere?: Where;
}

export interface PageRows<T> {
  data: T[];
  hasMore: boolean;
  total?: number;
}

const both = <Where>(scope: Where | undefined, where: Where | undefined) =>
  (scope && where ? { AND: [scope, where] } : (scope ?? where)) as
    Where | undefined;

/**
 * Reads one page through a model's `findMany` (a row past `take` says
 * whether another page follows) and, when `countWhere` is set, counts the
 * rows it matches through the model's `count`, beside it. `scope` (the
 * parent's id, a state every row of the list has) applies to both and is
 * ANDed with the window's clauses, so an `OR` in either survives.
 */
export const findPage = async <T, Where>(
  args: PageArgs<Where>,
  read: {
    scope?: Where;
    findMany: (q: {
      where?: Where;
      orderBy: PageArgs<Where>["orderBy"];
      take: number;
    }) => Promise<T[]>;
    count: (q: { where?: Where }) => Promise<number>;
  }
): Promise<PageRows<T>> => {
  const [rows, total] = await Promise.all([
    read.findMany({
      where: both(read.scope, args.where),
      orderBy: args.orderBy,
      take: args.take + 1,
    }),
    args.countWhere === undefined
      ? undefined
      : read.count({ where: both(read.scope, args.countWhere) }),
  ]);
  const hasMore = rows.length > args.take;
  return {
    data: hasMore ? rows.slice(0, args.take) : rows,
    hasMore,
    ...(total !== undefined && { total }),
  };
};
