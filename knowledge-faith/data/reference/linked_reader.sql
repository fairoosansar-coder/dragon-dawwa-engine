CREATE VIEW linked_reader as select c.op_collection,c.op_number,c.status,c.unique_normalized_text_language,s.*
                  from classic_crosswalk c join HadithTable s on c.sunnah_arabicURN=cast(s.arabicURN as text);
