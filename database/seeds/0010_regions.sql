-- Seed regions for migration 0010. FROZEN: never edit this file.
-- To change regions, add a new seed file and a new migration.
-- Centroids are approximate area centres entered by hand (no geocoding API).
-- POINT(longitude latitude), WGS84.

INSERT INTO regions (id, parent_id, level, code, name, centroid, sort_order) VALUES
('0003d90e-9ee3-4d13-8598-ab5c222cb12b', NULL, 'country', 'my', 'Malaysia', NULL, 10),
('b8af52cd-ea91-40be-857a-4e38c954ef86', '0003d90e-9ee3-4d13-8598-ab5c222cb12b', 'state', 'my-kl', 'Kuala Lumpur', NULL, 10),
('7b54eaee-b71a-4747-af8f-482aa36a0f70', '0003d90e-9ee3-4d13-8598-ab5c222cb12b', 'state', 'my-sgr', 'Selangor', NULL, 20);

-- Kuala Lumpur areas
INSERT INTO regions (id, parent_id, level, code, name, centroid, sort_order) VALUES
('f1cfb68b-d7a5-4963-951c-863d0f0e6a55', 'b8af52cd-ea91-40be-857a-4e38c954ef86', 'area', 'my-kl-city-centre', 'City Centre', 'SRID=4326;POINT(101.6953 3.1478)', 10),
('0e969ece-4178-40c5-ac78-31cd7a25edfe', 'b8af52cd-ea91-40be-857a-4e38c954ef86', 'area', 'my-kl-klcc', 'KLCC', 'SRID=4326;POINT(101.7123 3.1579)', 20),
('a95d5aca-1172-4c23-8c90-eb084d75d0c3', 'b8af52cd-ea91-40be-857a-4e38c954ef86', 'area', 'my-kl-bukit-bintang', 'Bukit Bintang', 'SRID=4326;POINT(101.7108 3.1466)', 30),
('cca3ca97-39ab-4709-ad6b-5a9484ae6ad1', 'b8af52cd-ea91-40be-857a-4e38c954ef86', 'area', 'my-kl-brickfields', 'Brickfields', 'SRID=4326;POINT(101.6860 3.1300)', 40),
('c97f4c29-0a35-44ce-a342-fc70cf2364a4', 'b8af52cd-ea91-40be-857a-4e38c954ef86', 'area', 'my-kl-bangsar', 'Bangsar', 'SRID=4326;POINT(101.6710 3.1300)', 50),
('bfcecd1a-6954-4128-a46e-d0bb4ae3d7c4', 'b8af52cd-ea91-40be-857a-4e38c954ef86', 'area', 'my-kl-damansara-heights', 'Damansara Heights', 'SRID=4326;POINT(101.6630 3.1510)', 60),
('67fb88e3-231c-48a5-b7c9-4841c5302a04', 'b8af52cd-ea91-40be-857a-4e38c954ef86', 'area', 'my-kl-sri-hartamas', 'Sri Hartamas', 'SRID=4326;POINT(101.6500 3.1620)', 70),
('b7da1cb6-9ecd-4e45-bca6-0a37e1725d16', 'b8af52cd-ea91-40be-857a-4e38c954ef86', 'area', 'my-kl-mont-kiara', 'Mont Kiara', 'SRID=4326;POINT(101.6510 3.1710)', 80),
('40a04b6e-2fe6-4b57-9100-d83d7f95db5f', 'b8af52cd-ea91-40be-857a-4e38c954ef86', 'area', 'my-kl-desa-parkcity', 'Desa ParkCity', 'SRID=4326;POINT(101.6290 3.1870)', 90),
('08e6d1e2-7c7d-4308-ab8c-7e49378934d2', 'b8af52cd-ea91-40be-857a-4e38c954ef86', 'area', 'my-kl-kepong', 'Kepong', 'SRID=4326;POINT(101.6360 3.2140)', 100),
('9ebe6e85-1c07-4a9a-93d7-5f3b0d3ebe75', 'b8af52cd-ea91-40be-857a-4e38c954ef86', 'area', 'my-kl-segambut', 'Segambut', 'SRID=4326;POINT(101.6680 3.1840)', 110),
('7da2be32-a671-46ad-971b-e37964eee543', 'b8af52cd-ea91-40be-857a-4e38c954ef86', 'area', 'my-kl-titiwangsa', 'Titiwangsa', 'SRID=4326;POINT(101.7040 3.1790)', 120),
('8600180f-f902-45e8-9ca4-37be9227cee3', 'b8af52cd-ea91-40be-857a-4e38c954ef86', 'area', 'my-kl-setapak', 'Setapak', 'SRID=4326;POINT(101.7180 3.1960)', 130),
('887627f6-d1e2-449b-a962-ca805e439c11', 'b8af52cd-ea91-40be-857a-4e38c954ef86', 'area', 'my-kl-wangsa-maju', 'Wangsa Maju', 'SRID=4326;POINT(101.7350 3.2050)', 140),
('aca2b933-f7c1-4264-aa1a-48c3ab6d5dc2', 'b8af52cd-ea91-40be-857a-4e38c954ef86', 'area', 'my-kl-cheras', 'Cheras', 'SRID=4326;POINT(101.7260 3.1060)', 150),
('541f2291-aad7-46ef-b2e5-5c7db4683716', 'b8af52cd-ea91-40be-857a-4e38c954ef86', 'area', 'my-kl-kuchai-lama', 'Kuchai Lama', 'SRID=4326;POINT(101.6850 3.0900)', 160),
('32b0654b-b073-4aa9-ac74-5fb290fa9cfc', 'b8af52cd-ea91-40be-857a-4e38c954ef86', 'area', 'my-kl-sri-petaling', 'Sri Petaling', 'SRID=4326;POINT(101.6880 3.0700)', 170),
('ce4e1e49-5508-437c-8c59-a51f4c21ffb2', 'b8af52cd-ea91-40be-857a-4e38c954ef86', 'area', 'my-kl-bukit-jalil', 'Bukit Jalil', 'SRID=4326;POINT(101.6920 3.0580)', 180);

-- Selangor areas
INSERT INTO regions (id, parent_id, level, code, name, centroid, sort_order) VALUES
('577ab2cc-52af-4f71-822f-02a438794842', '7b54eaee-b71a-4747-af8f-482aa36a0f70', 'area', 'my-sgr-petaling-jaya', 'Petaling Jaya', 'SRID=4326;POINT(101.6067 3.1073)', 10),
('e572044c-34b4-4ad1-9dff-182661bc212e', '7b54eaee-b71a-4747-af8f-482aa36a0f70', 'area', 'my-sgr-kota-damansara', 'Kota Damansara', 'SRID=4326;POINT(101.5790 3.1640)', 20),
('e045f9dc-2d07-4885-b6b7-f5c510587b19', '7b54eaee-b71a-4747-af8f-482aa36a0f70', 'area', 'my-sgr-subang-jaya', 'Subang Jaya', 'SRID=4326;POINT(101.5850 3.0498)', 30),
('38ca6029-ceb7-47c8-b9e1-942d77406def', '7b54eaee-b71a-4747-af8f-482aa36a0f70', 'area', 'my-sgr-puchong', 'Puchong', 'SRID=4326;POINT(101.6170 3.0250)', 40),
('c47ae568-2a8e-4963-a620-96712f421d3d', '7b54eaee-b71a-4747-af8f-482aa36a0f70', 'area', 'my-sgr-shah-alam', 'Shah Alam', 'SRID=4326;POINT(101.5185 3.0733)', 50),
('77715e63-47e3-4eb3-88dc-08345c281f3f', '7b54eaee-b71a-4747-af8f-482aa36a0f70', 'area', 'my-sgr-setia-alam', 'Setia Alam', 'SRID=4326;POINT(101.4590 3.1080)', 60),
('0b050307-0a3f-4659-a41a-75dbf302fe30', '7b54eaee-b71a-4747-af8f-482aa36a0f70', 'area', 'my-sgr-klang', 'Klang', 'SRID=4326;POINT(101.4456 3.0449)', 70),
('5d869c36-5057-4a5a-b323-c5c4979092e9', '7b54eaee-b71a-4747-af8f-482aa36a0f70', 'area', 'my-sgr-sungai-buloh', 'Sungai Buloh', 'SRID=4326;POINT(101.5800 3.2070)', 80),
('f2211307-e11e-4313-93b7-84653141cb4c', '7b54eaee-b71a-4747-af8f-482aa36a0f70', 'area', 'my-sgr-rawang', 'Rawang', 'SRID=4326;POINT(101.5770 3.3210)', 90),
('c87e9772-adfa-4b68-96bc-74d30996fbd7', '7b54eaee-b71a-4747-af8f-482aa36a0f70', 'area', 'my-sgr-selayang', 'Selayang', 'SRID=4326;POINT(101.6510 3.2510)', 100),
('1ce166f0-9b81-449d-8fb6-978eaa9dea29', '7b54eaee-b71a-4747-af8f-482aa36a0f70', 'area', 'my-sgr-gombak', 'Gombak', 'SRID=4326;POINT(101.7000 3.2530)', 110),
('4d699abb-9e97-4532-ac51-ebec7c8fdfd0', '7b54eaee-b71a-4747-af8f-482aa36a0f70', 'area', 'my-sgr-ampang', 'Ampang', 'SRID=4326;POINT(101.7630 3.1490)', 120),
('e39c4b01-77ab-4de7-951e-edc4d0f37058', '7b54eaee-b71a-4747-af8f-482aa36a0f70', 'area', 'my-sgr-seri-kembangan', 'Seri Kembangan', 'SRID=4326;POINT(101.7070 3.0220)', 130),
('dc2b0f01-b64b-4efb-a357-33db62006970', '7b54eaee-b71a-4747-af8f-482aa36a0f70', 'area', 'my-sgr-kajang', 'Kajang', 'SRID=4326;POINT(101.7870 2.9935)', 140),
('a9fa7d7f-b009-410b-95fc-e14a3efce041', '7b54eaee-b71a-4747-af8f-482aa36a0f70', 'area', 'my-sgr-bangi', 'Bangi', 'SRID=4326;POINT(101.7600 2.9600)', 150),
('cf2cb930-6448-4132-a854-b13d4bd56cba', '7b54eaee-b71a-4747-af8f-482aa36a0f70', 'area', 'my-sgr-semenyih', 'Semenyih', 'SRID=4326;POINT(101.8430 2.9510)', 160),
('1d95240e-776d-40ef-a016-b1b5716db4bd', '7b54eaee-b71a-4747-af8f-482aa36a0f70', 'area', 'my-sgr-cyberjaya', 'Cyberjaya', 'SRID=4326;POINT(101.6559 2.9213)', 170),
('0fac5ebe-ee99-4f5a-b416-3903fbeda8d9', '7b54eaee-b71a-4747-af8f-482aa36a0f70', 'area', 'my-sgr-batu-caves', 'Batu Caves', 'SRID=4326;POINT(101.6840 3.2379)', 180);
