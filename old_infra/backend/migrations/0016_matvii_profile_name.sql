UPDATE users
   SET first_name = 'Tivanov',
       last_name = 'Matvii',
       display_name = 'Tivanov Matvii',
       updated_at = CURRENT_TIMESTAMP
 WHERE id = 1885
   AND lower(trim(display_name)) = 'matvii';
