UPDATE users
   SET first_name = 'Vlad',
       last_name = 'Sobachinskiy',
       display_name = 'Vlad Sobachinskiy',
       skill_level = 'amateur',
       elo = 1200,
       initial_elo = MIN(4000, MAX(0, COALESCE(initial_elo, elo, 1200) + 1200 - COALESCE(elo, 1200))),
       updated_at = CURRENT_TIMESTAMP
 WHERE lower(trim(display_name)) = 'vlad';
