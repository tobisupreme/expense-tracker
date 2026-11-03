/** Postgres DATE <-> "YYYY-MM-DD". Prisma maps DATE to a JS Date at UTC midnight. */
export const toDbDate = (d: string) => new Date(`${d}T00:00:00Z`);
export const fromDbDate = (d: Date) => d.toISOString().slice(0, 10);
export const fromDbDateOrNull = (d: Date | null) => (d ? fromDbDate(d) : null);
