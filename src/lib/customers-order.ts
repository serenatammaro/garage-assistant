/**
 * Customers have a single "name" field ("Mario Rossi"). The surname is taken as the last word,
 * keeping a preceding particle with it ("De Luca", "Della Valle", "Lo Russo").
 * Customers without a name go last; ties are broken by the full name.
 */
const PARTICLES = ["de", "di", "da", "del", "della", "dello", "delle", "degli", "dal", "dalla", "lo", "la", "le", "van", "von", "mc"];

export const SURNAME_EXPR = `(select case
    when n >= 2 and w[n - 1] in (${PARTICLES.map((p) => `'${p}'`).join(", ")}) then w[n - 1] || ' ' || w[n]
    else w[n] end
  from (select w, array_length(w, 1) as n
        from (select regexp_split_to_array(lower(trim(c.name)), '\\s+') as w) a) b)`;

export const SURNAME_ORDER = `${SURNAME_EXPR} nulls last, lower(c.name)`;
