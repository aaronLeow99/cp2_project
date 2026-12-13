-- Seed categories for migration 0010. FROZEN: never edit this file.
-- To change categories, add a new seed file and a new migration.
-- `name` is the English fallback; display names come from i18n keyed by `code` (§6.2).
-- `icon` is a lucide icon name; `cover_color_key` is one of the 8 cover token pairs.

-- Existing categories from 0003 keep their ids (clients reference them); these are the pilot.
UPDATE categories SET is_pilot = true, icon = 'goal', cover_color_key = 'orange', sort_order = 10
WHERE code = 'futsal';
UPDATE categories SET is_pilot = true, icon = 'feather', cover_color_key = 'green', sort_order = 20
WHERE code = 'badminton';
UPDATE categories SET is_pilot = true, icon = 'dices', cover_color_key = 'violet', sort_order = 30
WHERE code = 'board-games';

INSERT INTO categories
    (id, code, name, is_team_based, is_outdoor, is_pilot, icon, cover_color_key, sort_order)
VALUES
('83b9268c-976d-4921-b814-898ca04f651b', 'mahjong', 'Mahjong', false, false, false, 'grid-3x3', 'rose', 40),
('e32b7fb5-5f4c-475f-8d5f-fca268551324', 'basketball', 'Basketball', true, false, false, 'dribbble', 'amber', 50),
('9224778a-da64-4d99-a3a7-79fa3f2addc3', 'volleyball', 'Volleyball', true, false, false, 'volleyball', 'blue', 60),
('c342f9ff-3f61-4b9f-bae2-110eefa1e23d', 'pickleball', 'Pickleball', false, false, false, 'circle-dot', 'teal', 70),
('4dfbd3ed-af3d-4c07-8999-bfcc46023581', 'table-tennis', 'Table tennis', false, false, false, 'circle-dot', 'slate', 80),
('e87d2a2e-85b5-4d66-9191-ac87954959f9', 'football', 'Football', true, true, false, 'trophy', 'green', 90),
('ffd91371-2a9b-45cf-800e-bb39e311549a', 'hiking', 'Hiking', false, true, false, 'mountain', 'teal', 100),
('c52f62fa-00b5-4fc7-a206-89305039a740', 'running', 'Running', false, true, false, 'footprints', 'orange', 110),
('c6e523e8-980d-4140-b752-05d0c0df8f28', 'karaoke', 'Karaoke', false, false, false, 'mic-vocal', 'violet', 120);
