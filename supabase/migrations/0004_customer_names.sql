-- Separate first name and surname for customers. "name" stays as the full display name
-- ("Nome Cognome"), kept in step by the application.
alter table customers add column if not exists first_name text;
alter table customers add column if not exists last_name text;

-- Backfill: the surname is the last word, with a preceding particle kept ("De Luca", "Della Valle").
update customers c
set first_name = nullif(trim(array_to_string(w[1:n - k], ' ')), ''),
    last_name = nullif(trim(array_to_string(w[n - k + 1:n], ' ')), '')
from (
  select id, w, n,
    case when n >= 3 and lower(w[n - 1]) in ('de','di','da','del','della','dello','delle','degli','dal','dalla','lo','la','le','van','von','mc') then 2
         when n >= 2 then 1 else 0 end as k
  from (select id, w, array_length(w, 1) as n
        from (select id, regexp_split_to_array(trim(name), '\s+') as w from customers where name is not null and trim(name) <> '') a) b
) s
where c.id = s.id and c.first_name is null and c.last_name is null;

-- A single word is kept as the surname.
update customers set last_name = trim(name) where first_name is null and last_name is null and name is not null and trim(name) <> '';

create index if not exists customers_last_name on customers(tenant_id, lower(last_name));
