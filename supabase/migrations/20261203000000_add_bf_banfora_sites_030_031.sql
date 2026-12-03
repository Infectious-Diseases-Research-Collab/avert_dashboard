-- Add Burkina Faso sites 030 (CSPS Secteur 8) and 031 (CSPS de Nafona) in the
-- new Tannounyan region, Banfora district/commune, with their villages and the
-- 999 "not in the study area" rows, all from BF_Villages.xlsx (2026-12-03).
-- Village names are trimmed: the sheet has trailing spaces (and a no-break
-- space) on "Nafona 1" and "Koumabara".
--
-- In public.villages, district/subcounty/parish hold BF's region/district/
-- commune and mrcid/mrc hold the site code and name, as in
-- 20261105020000_replace_bf_villages_from_sheet.sql. That table has no primary
-- key, so each row is inserted only if it isn't there yet; facilities upsert
-- on (country, mrc). Safe to re-run. transmission_zone left null, as for
-- 014-029.

insert into public.facilities (country, mrc, name, district, region, latitude, longitude) values
  ('BF','030','CSPS Secteur 8','Banfora','Tannounyan',10.651255,-4.755),
  ('BF','031','CSPS de Nafona','Banfora','Tannounyan',10.6689166667,-4.76430555556)
on conflict (country, mrc) do update
  set name = excluded.name,
      district = excluded.district,
      region = excluded.region,
      latitude = excluded.latitude,
      longitude = excluded.longitude;

insert into public.villages
  (countryid, country, districtid, district, subcountyid, subcounty, parishid, parish, villageid, village, mrcid, mrc)
select v.*
  from (values
    (2,'Burkina Faso',4,'Tannounyan',1,'Banfora',1,'Banfora',1,'Secteur 8',30,'CSPS Secteur 8'),
    (2,'Burkina Faso',4,'Tannounyan',1,'Banfora',1,'Banfora',2,'Kiribina',30,'CSPS Secteur 8'),
    (2,'Burkina Faso',4,'Tannounyan',1,'Banfora',1,'Banfora',3,'Nafona 2',31,'CSPS de Nafona'),
    (2,'Burkina Faso',4,'Tannounyan',1,'Banfora',1,'Banfora',4,'Nafona 1',31,'CSPS de Nafona'),
    (2,'Burkina Faso',4,'Tannounyan',1,'Banfora',1,'Banfora',5,'Koumabara',31,'CSPS de Nafona'),
    (2,'Burkina Faso',4,'Tannounyan',999,'Ne réside pas dans le district d''étude',999,'999',999,'999',999,'999'),
    (2,'Burkina Faso',4,'Tannounyan',1,'Banfora',999,'Ne réside pas dans la commune d''étude',999,'999',999,'999'),
    (2,'Burkina Faso',4,'Tannounyan',1,'Banfora',1,'Banfora',999,'Ne réside pas dans le village d''étude',999,'999'),
    (2,'Burkina Faso',999,'Ne réside pas dans la région d''étude',999,'999',999,'999',999,'999',30,'CSPS Secteur 8'),
    (2,'Burkina Faso',999,'Ne réside pas dans la région d''étude',999,'999',999,'999',999,'999',31,'CSPS de Nafona')
  ) as v(countryid, country, districtid, district, subcountyid, subcounty, parishid, parish, villageid, village, mrcid, mrc)
 where not exists (
   select 1 from public.villages x
    where x.countryid = v.countryid and x.districtid = v.districtid
      and x.subcountyid = v.subcountyid and x.parishid = v.parishid
      and x.villageid = v.villageid and x.mrcid = v.mrcid
 );
