-- Record the correct GPS coordinates for BF site 021 (CSPS de Fara), as given
-- in BF_Villages.xlsx (GPS Coordinates tab) and confirmed by the user on
-- 2026-12-03. Production already holds these values (they were fixed outside
-- the migrations); this keeps a rebuild from restoring the old value
-- (12.582006, -1.298862) from 20260929000000_add_bf_facilities_014_025.sql,
-- which is about 198 km from Fara -- the same wrong value 029 once had.
update public.facilities
set latitude = 11.5285634,
    longitude = -2.7665227
where country = 'BF'
  and mrc = '021';
