CREATE TABLE HadithTable (collection TEXT, bookNumber TEXT, babID TEXT, englishBabNumber TEXT, arabicBabNumber TEXT, hadithNumber TEXT, ourHadithNumber INTEGER NOT NULL, arabicURN INTEGER PRIMARY KEY, arabicBabName TEXT, arabicText TEXT, arabicgrade1 TEXT, englishURN INTEGER NOT NULL UNIQUE, englishBabName TEXT, englishText TEXT, englishgrade1 TEXT, last_updated TEXT, xrefs TEXT);

CREATE INDEX source_number on HadithTable(collection,hadithNumber);

CREATE INDEX source_book on HadithTable(collection,bookNumber);

CREATE TABLE import_meta(source_sha256 text, parsed_rows integer, insert_groups integer);

CREATE TABLE classic_crosswalk ("op_collection" TEXT, "op_number" TEXT, "status" TEXT, "unique_normalized_text_language" TEXT, "sunnah_arabicURN" TEXT, "sunnah_hadithNumber" TEXT, "sunnah_book" TEXT, "op_english_book" TEXT, "same_number_candidate_urns" TEXT, "any_exact_text_candidate_urns" TEXT);

CREATE TABLE encyclopedia_candidates ("language" TEXT, "hadeethenc_id" TEXT, "status" TEXT, "sunnah_arabicURN_candidates" TEXT);

CREATE TABLE classic_counts ("collection" TEXT, "reader_keys" TEXT, "source_rows" TEXT, "reader_ar" TEXT, "reader_en" TEXT, "reader_ta" TEXT, "text-same-number" TEXT, "text-different-number" TEXT, "ambiguous-text-or-reader-key" TEXT, "ambiguous-number-only" TEXT, "number-only-unverified" TEXT, "no-exact-link" TEXT, "no-source-collection" TEXT);

CREATE TABLE sunnah_coverage ("collection_or_forty_partition" TEXT, "source_rows" TEXT, "linked_unique_urns" TEXT, "without_accepted_link" TEXT);

CREATE TABLE edition_manifest ("edition" TEXT, "git_blob" TEXT, "sha256" TEXT, "source_rows" TEXT);

CREATE UNIQUE INDEX reader_key on classic_crosswalk(op_collection,op_number);

CREATE UNIQUE INDEX accepted_urn on classic_crosswalk(sunnah_arabicURN) where sunnah_arabicURN is not null;

CREATE UNIQUE INDEX encyclopedia_key on encyclopedia_candidates(language,hadeethenc_id);

CREATE VIEW linked_reader as select c.op_collection,c.op_number,c.status,c.unique_normalized_text_language,s.*
                  from classic_crosswalk c join HadithTable s on c.sunnah_arabicURN=cast(s.arabicURN as text);

