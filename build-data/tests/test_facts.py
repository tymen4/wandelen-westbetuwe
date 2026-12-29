from facts import about_kind, add_facts, match_wikidata, monument_fact, split_sentences, wikipedia_fact


def test_split_sentences_keeps_abbreviations_and_initials_together():
    text = "De kerk is gebouwd ca. 1450 door J. Jansen. Later is de toren verhoogd. Zie nr. 12 voor meer."
    assert split_sentences(text) == ["De kerk is gebouwd ca. 1450 door J. Jansen.", "Later is de toren verhoogd.", "Zie nr. 12 voor meer."]


def test_wikipedia_fact_takes_opening_and_most_interesting_sentence():
    text = ("De Vrijheid is een korenmolen in Beesd.\n\n"
            "De molen staat aan de rand van het dorp. De molen is in 1826 gebouwd en in 1975 gerestaureerd. Het is een ronde stenen molen.")
    fact = wikipedia_fact(text)
    assert fact == "De Vrijheid is een korenmolen in Beesd. De molen is in 1826 gebouwd en in 1975 gerestaureerd."


def test_wikipedia_fact_only_uses_whole_sentences_from_the_source():
    text = "Fort X is een fort bij Y. " + "Het fort is in 1845 gebouwd als onderdeel van de Nieuwe Hollandse Waterlinie. " * 3
    fact = wikipedia_fact(text)
    for sentence in split_sentences(fact):
        assert sentence in text
    assert len(fact) <= 330


def test_wikipedia_fact_empty_without_text():
    assert wikipedia_fact("") == ""
    assert wikipedia_fact("Kort.") == ""


def test_monument_fact_tidies_capitals_and_adds_year():
    desc = "BOERDERIJ, eerste helft negentiende eeuw, waarvan woonhuis en stal een T-vormige plattegrond beslaan. Het rechts onderkelderde woongedeelte heeft een met riet gedekt zadeldak."
    fact = monument_fact(desc, "07 december 1971")
    assert fact.startswith("Boerderij, eerste helft negentiende eeuw")
    assert fact.endswith("Rijksmonument sinds 1971.")
    assert "zadeldak." in fact


def test_monument_fact_cuts_one_very_long_sentence_and_marks_it():
    fact = monument_fact("Pand " + "met een lange gevel en veel ramen, " * 20 + "einde.", "")
    assert fact.endswith("…")
    assert len(fact) <= 245


def test_monument_fact_empty_without_description():
    assert monument_fact("", "01 januari 1970") == ""


ITEMS = [
    {"qid": "Q1", "label": "Molen De Vrijheid", "title": "De Vrijheid (Beesd)", "lat": 51.8870, "lng": 5.1930, "rm": ["8865"]},
    {"qid": "Q2", "label": "Beesd", "title": "Beesd", "lat": 51.8871, "lng": 5.1931, "rm": []},
    {"qid": "Q3", "label": "Fort Asperen", "title": "Fort Asperen", "lat": 51.8800, "lng": 5.1200, "rm": []},
]


def test_match_by_monument_number_wins():
    poi = {"id": "rm8865", "cat": "monument", "name": "Rijksmonument: molen", "lat": 51.0, "lng": 5.0,
           "url": "https://monumentenregister.cultureelerfgoed.nl/monumenten/8865"}
    assert match_wikidata(poi, ITEMS)["qid"] == "Q1"


def test_match_by_osm_tag():
    poi = {"id": "w1", "cat": "eten", "name": "Café", "lat": 51.0, "lng": 5.0}
    assert match_wikidata(poi, ITEMS, {"wikidata": "Q3"})["qid"] == "Q3"
    assert match_wikidata(poi, ITEMS, {"wikipedia": "nl:Fort_Asperen"})["qid"] == "Q3"


def test_match_nearby_needs_same_kind_not_the_village_article():
    molen = {"id": "w2", "cat": "molen", "name": "De Vrijheid", "lat": 51.88702, "lng": 5.19302}
    assert match_wikidata(molen, ITEMS)["qid"] == "Q1"
    kerk = {"id": "w3", "cat": "kerk", "name": "Hervormde Kerk", "lat": 51.88702, "lng": 5.19302}
    assert match_wikidata(kerk, ITEMS) is None


def test_match_by_proper_name_a_bit_further_away():
    fort = {"id": "w4", "cat": "fort", "name": "Fort bij Asperen", "lat": 51.8808, "lng": 5.1205}
    assert match_wikidata(fort, ITEMS)["qid"] == "Q3"


def test_benches_and_cafes_never_get_a_nearby_article():
    bank = {"id": "n5", "cat": "bank", "name": "Bankje", "lat": 51.8870, "lng": 5.1930}
    assert match_wikidata(bank, ITEMS) is None


def test_add_facts_prefers_wikipedia_then_register_and_drops_wrong_monument_link():
    pois = [
        {"id": "w2", "cat": "molen", "name": "De Vrijheid", "lat": 51.88702, "lng": 5.19302},
        {"id": "rm1", "cat": "monument", "name": "Rijksmonument: boerderij", "lat": 51.9, "lng": 5.2,
         "url": "https://monumentenregister.cultureelerfgoed.nl/monumenten/1"},
        {"id": "w9", "cat": "kerk", "name": "Hervormde Kerk", "lat": 51.95, "lng": 5.25,
         "monument": "https://monumentenregister.cultureelerfgoed.nl/monumenten/1"},
        {"id": "n5", "cat": "bank", "name": "Bankje", "lat": 51.8870, "lng": 5.1930},
    ]
    texts = {"De Vrijheid (Beesd)": "De Vrijheid is een korenmolen in Beesd.\n\nDe molen is in 1826 gebouwd."}
    record = lambda num: {"omschrijving": "BOERDERIJ met rieten dak uit de achttiende eeuw.", "inschrijving": "07 december 1971"}
    stats = add_facts(pois, ITEMS, texts, {}, record)
    assert pois[0]["factBy"] == "wikipedia" and "1826" in pois[0]["fact"]
    assert pois[0]["factUrl"] == "https://nl.wikipedia.org/wiki/De_Vrijheid_%28Beesd%29"
    assert pois[1]["factBy"] == "rce" and pois[1]["fact"].startswith("Boerderij met rieten dak")
    assert "monument" not in pois[2] and "fact" not in pois[2]
    assert "fact" not in pois[3]
    assert stats == {"wikipedia": 1, "rce": 1, "link_weg": 1}


def test_split_sentences_keeps_double_initials_together():
    text = "Het orgel werd gebouwd door de firma K.B. van Vulpen. Het is in 1975 geplaatst."
    assert split_sentences(text) == ["Het orgel werd gebouwd door de firma K.B. van Vulpen.", "Het is in 1975 geplaatst."]


def test_wikipedia_fact_does_not_glue_a_heading_to_a_sentence():
    text = "De synagoge van X is een voormalige synagoge.\n\nGeschiedenis\nDe synagoge is in 1867 gebouwd en in juli 1868 ingewijd."
    assert wikipedia_fact(text) == "De synagoge van X is een voormalige synagoge. De synagoge is in 1867 gebouwd en in juli 1868 ingewijd."


def test_match_never_links_a_church_to_a_castle_with_the_same_place_name():
    items = [{"qid": "Q9", "label": "Huis te Oosterwijk", "title": "Huis te Oosterwijk", "lat": 51.9, "lng": 5.1, "rm": []}]
    kerk = {"id": "w7", "cat": "kerk", "name": "Herv. Gem. Oosterwijk", "lat": 51.9002, "lng": 5.1002}
    assert match_wikidata(kerk, items) is None


def test_wikipedia_fact_skips_sentences_that_lean_on_the_previous_one():
    text = ("Kasteel X is een middeleeuws kasteel in Y.\n\n"
            "Het kasteel was van heer Jan. In 1415 overleed deze en kwam het bouwwerk aan zijn zoon. Het is waarschijnlijk in 1300 gebouwd. Dit leidde in 1830 tot een restauratie.")
    assert wikipedia_fact(text) == "Kasteel X is een middeleeuws kasteel in Y."


def test_about_kind_ignores_the_name_itself():
    assert about_kind("Schuilkerke was een kasteel of adellijk huis in Waardenburg.", "Schuilkerke", "kerk") is False
    assert about_kind("De Hervormde kerk is een kerkgebouw in het dorp Tricht.", "Hervormde kerk (Tricht)", "kerk") is True
    assert about_kind("Het Heilig Hartbeeld is een standbeeld in Dreumel.", "Heilig Hartbeeld (Dreumel)", "kerk") is False
    assert about_kind("De Sara Catharina is een windmolen in Kerkdriel.", "Sara Catharina", "molen") is True
    assert about_kind("GeoFort is een interactief science center.", "GeoFort", "fort") is False
    assert about_kind("Iets is een winkel.", "Iets", "eten") is True
    assert about_kind("Fort Everdingen is een fort dat gelegen is op de grens tussen twee gemeenten.", "Fort Everdingen", "fort") is True
