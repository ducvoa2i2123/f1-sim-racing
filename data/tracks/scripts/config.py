"""Per-circuit choices: where the geometry comes from and what is special about it.

method
  bacinger    GeoJSON centreline from bacinger/f1-circuits
  chain       listed OpenStreetMap ways joined end to end
  trace       OSM vertices followed along the registered outline
  snap        registered outline slid sideways onto the OSM road centrelines
  registered  outline placed and rotated on OSM, own shape kept, scaled to the official length
  hanoi / phoenix / riverside / caesars / avus   special cases, see build_tracks.py
"""
COUNTRY = {
    "Australia": "AU", "Morocco": "MA", "United Kingdom": "GB", "Portugal": "PT", "Mexico": "MX", "Brazil": "BR",
    "Italy": "IT", "Argentina": "AR", "West Germany": "DE", "Germany": "DE", "Bahrain": "BH", "Azerbaijan": "AZ",
    "India": "IN", "France": "FR", "United States": "US", "Switzerland": "CH", "Spain": "ES", "Monaco": "MC",
    "Belgium": "BE", "Canada": "CA", "Netherlands": "NL", "Japan": "JP", "Hungary": "HU", "Turkey": "TR",
    "Saudi Arabia": "SA", "South Korea": "KR", "South Africa": "ZA", "Qatar": "QA", "Singapore": "SG",
    "Austria": "AT", "Sweden": "SE", "Malaysia": "MY", "China": "CN", "Russia": "RU",
    "United Arab Emirates": "AE", "Vietnam": "VN",
}


def bac(article, code, layout, **kw):
    return dict(article=article, method="bacinger", ref=code, layout=layout, **kw)


def osm(article, method, layout, **kw):
    return dict(article=article, method=method, layout=layout, **kw)


# id -> settings. `article` is the Wikipedia article linked in "List of Formula One circuits".
CIRCUITS = {
    "hanoi": dict(article="Hanoi Circuit", method="hanoi", layout=None),
    # ---- geographic centreline from bacinger/f1-circuits
    "austin": bac("Circuit of the Americas", "us-2012", "austin-1"),
    "bahrain": bac("Bahrain International Circuit", "bh-2002", "bahrain-1"),
    "baku": bac("Baku City Circuit", "az-2016", "baku-1"),
    "buenos-aires": bac("Autódromo Oscar y Juan Gálvez", "ar-1952", "buenos-aires-4"),
    "catalunya": bac("Circuit de Barcelona-Catalunya", "es-1991", "catalunya-6"),
    "hockenheimring": bac("Hockenheimring", "de-1932", "hockenheimring-4"),
    "hungaroring": bac("Hungaroring", "hu-1986", "hungaroring-3"),
    "imola": bac("Imola Circuit", "it-1953", "imola-3"),
    "interlagos": bac("Interlagos Circuit", "br-1940", "interlagos-2"),
    "istanbul": bac("Istanbul Park", "tr-2005", "istanbul-1"),
    "jacarepagua": bac("Autódromo Internacional Nelson Piquet", "br-1977", "jacarepagua-1", north_up=False,
                       note="Demolished for the 2016 Olympic Park, so position and rotation could not be checked."),
    "jeddah": bac("Jeddah Corniche Circuit", "sa-2021", "jeddah-1"),
    "las-vegas": bac("Las Vegas Strip Circuit", "us-2023", "las-vegas-1"),
    "lusail": bac("Lusail International Circuit", "qa-2004", "lusail-1"),
    "madring": bac("Madring", "es-2026", "madring-1"),
    "magny-cours": bac("Circuit de Nevers Magny-Cours", "fr-1960", "magny-cours-3"),
    "marina-bay": bac("Marina Bay Street Circuit", "sg-2008", "marina-bay-4"),
    "melbourne": bac("Albert Park Circuit", "au-1953", "melbourne-2"),
    "mexico-city": bac("Autódromo Hermanos Rodríguez", "mx-1962", "mexico-city-3"),
    "miami": bac("Miami International Autodrome", "us-2022", "miami-1"),
    "monaco": bac("Circuit de Monaco", "mc-1929", "monaco-6"),
    "montreal": bac("Circuit Gilles Villeneuve", "ca-1978", "montreal-6"),
    "monza": bac("Monza Circuit", "it-1922", "monza-7"),
    "mugello": bac("Mugello Circuit", "it-1914", "mugello-1"),
    "nurburgring": bac("Nürburgring", "de-1927", "nurburgring-4",
                       note="GP-Strecke. The Nordschleife used until 1976 is not included."),
    "paul-ricard": bac("Circuit Paul Ricard", "fr-1969", "paul-ricard-3"),
    "portimao": bac("Algarve International Circuit", "pt-2008", "portimao-1"),
    "sepang": bac("Sepang International Circuit", "my-1999", "sepang-1"),
    "shanghai": bac("Shanghai International Circuit", "cn-2004", "shanghai-1"),
    "silverstone": bac("Silverstone Circuit", "gb-1948", "silverstone-8"),
    "sochi": bac("Sirius Autodrom", "ru-2014", "sochi-1"),
    "spa-francorchamps": bac("Circuit de Spa-Francorchamps", "be-1925", "spa-francorchamps-4"),
    "spielberg": bac("Red Bull Ring", "at-1969", "spielberg-3"),
    "suzuka": bac("Suzuka Circuit", "jp-1962", "suzuka-2"),
    "watkins-glen": bac("Watkins Glen International", "us-1956", "watkins-glen-3"),
    "yas-marina": bac("Yas Marina Circuit", "ae-2009", "yas-marina-2"),
    "zandvoort": bac("Circuit Zandvoort", "nl-1948", "zandvoort-5"),
    # ---- OpenStreetMap, track still exists
    "aida": osm("Okayama International Circuit", "chain", "aida-1", ways=[177330893]),
    "anderstorp": osm("Anderstorp Raceway", "trace", "anderstorp-1"),
    "brands-hatch": osm("Brands Hatch", "chain", "brands-hatch-2", official=3916, other_layout=True,
                        ways=[25804641, 171570166, 25805012, 25804653, 171570161, 25804669, 171570167, 25804846, 25804824,
                              25804875, 820329314, 171570164, 25804935, 171570162, 4906929, 25804993, 25804999, 25805047,
                              171570163, 25805049, 171570165, 25805072, 171570251, 171570252, 820329315],
                        layout_name="Grand Prix Circuit (2003-present)",
                        note="Present-day layout. Formula 1 used the 1976-87 version (4,206 m), which is no longer "
                             "mapped; the only outline found for it is a stylised drawing."),
    "buddh": osm("Buddh International Circuit", "chain", "buddh-1", official=5125,
                 ways=[188020620, 188020619, 169886195, 188020614, 188020617, 188020613],
                 length_note="Circuit article 5.125 km; the list of circuits says 5.141 km."),
    "bugatti": osm("Circuit de la Sarthe#Bugatti Circuit", "chain", "bugatti-1", official=4185, other_layout=True,
                   layout_name="Bugatti Circuit, present day",
                   ways=[258242164, 773623629, 773623628, 1101935455, 773623626, 773623627, 1101935457, 1101935456,
                         1101935458, 1101935459, 1101935460, 1101935461, 1101935462, 1101935463, 1101935464, 2313153,
                         1101935465, 1101935466],
                   note="Present-day layout. The 1967 Grand Prix used an earlier version (4,430 m) without today's "
                        "slower first corners."),
    "dijon": osm("Dijon-Prenois", "trace", "dijon-2", official=3801,
                 length_note="Circuit article 3.801 km; the list of circuits says 3.886 km."),
    "donington": osm("Donington Park", "chain", "donington-1",
                     ways=[242867013, 841515315, 842454041, 842454046, 841515305, 841515306, 841515342, 841515343,
                           841515319, 841515320, 841515321, 841515324, 28381201, 842454048, 841515326, 841515325,
                           841515314]),
    "east-london": osm("Prince George Circuit", "trace", "east-london-1"),
    "estoril": osm("Circuito do Estoril", "registered", "estoril-2", keep_scale=True,
                   note="1994-96 layout. Its wider first corners and final corner were rebuilt in 2000, so those parts "
                        "follow the outline; the rest coincides with OpenStreetMap."),
    "fuji": osm("Fuji Speedway", "chain", "fuji-2", ways=[148622740]),
    "indianapolis": osm("Indianapolis Motor Speedway", "registered", "indianapolis-2", keep_scale=True,
                        note="Road course of 2000-07. The 1950-60 rounds were run on the 2.5-mile oval."),
    "jarama": osm("Circuito del Jarama", "trace", "jarama-2"),
    "jerez": osm("Circuito de Jerez", "trace", "jerez-2"),
    "kyalami": osm("Kyalami", "trace", "kyalami-2",
                   note="1992-93 layout. The faster 1967-85 circuit is not included."),
    "mont-tremblant": osm("Circuit Mont-Tremblant", "chain", "mont-tremblant-1", official=4218, other_layout=True,
                          layout_name="Road Course (2004-present)",
                          ways=[1285316409, 1285316410, 1285316411, 1285316414, 176774725, 1285316413, 1285316412],
                          note="Present-day layout; it follows the circuit used in 1968 and 1970 (4,265 m) except for "
                               "small later changes."),
    "mosport": osm("Canadian Tire Motorsport Park", "chain", "mosport-1",
                   ways=[37059242] + list(range(1315971774, 1315971782))),
    "yeongam": osm("Korea International Circuit", "trace", "yeongam-1"),
    "zolder": osm("Circuit Zolder", "snap", "zolder-2",
                  length_note="3.4 % short of the official 4,262 m. Reason not established: the 1975-84 outline lies "
                              "within about 1 m of today's track wherever both exist, so the scale is right."),
    # ---- public roads, traced on today's OpenStreetMap roads
    "adelaide": osm("Adelaide Street Circuit", "snap", "adelaide-1"),
    "ain-diab": osm("Ain-Diab Circuit", "snap", "ain-diab-1"),
    "aintree": osm("Aintree Motor Racing Circuit", "snap", "aintree-1"),
    "bremgarten": osm("Circuit Bremgarten", "snap", "bremgarten-1", official=7280,
                      length_note="Circuit article 7.280 km; the list of circuits says 7.208 km.",
                      note="The road along the south edge was cut by the motorway, so that part follows the outline."),
    "clermont-ferrand": osm("Circuit de Charade", "snap", "clermont-ferrand-1"),
    "dallas": osm("Fair Park#Other notable events", "snap", "dallas-1",
                  length_note="3.4 % short of the official 3,901 m. The park roads have been rebuilt since 1984, so "
                              "corners may be cut.",
                  note="Fair Park was rebuilt after 1984. About a fifth of the lap has no surviving road under it."),
    "detroit": osm("Detroit Street Circuit", "snap", "detroit-2"),
    "long-beach": osm("Long Beach Street Circuit", "registered", "long-beach-3", keep_scale=True,
                      note="1983 layout, the last one used by Formula 1. The waterfront was rebuilt later."),
    "monsanto": osm("Circuito de Monsanto", "snap", "monsanto-1"),
    "montjuic": osm("Montjuïc Circuit", "trace", "montjuic-1", soften=5.0),
    "nivelles": osm("Nivelles-Baulers", "snap", "nivelles-1",
                    note="Demolished. The streets of the business park built on the site follow most of the track."),
    "pedralbes": osm("Pedralbes Circuit", "snap", "pedralbes-1"),
    "pescara": osm("Pescara Circuit", "snap", "pescara-1", spacing=10.0, soften=6.0),
    "porto": osm("Circuito da Boavista", "snap", "porto-1", official=7406,
                 length_note="Circuit article: 7.406 km for 1952-60. The list of circuits gives 7.775 km, which the "
                             "article assigns to 1950-51."),
    "reims": osm("Reims-Gueux", "snap", "reims-2", soften=8.0),
    "rouen": osm("Rouen-Les-Essarts", "snap", "rouen-2"),
    "valencia": osm("Valencia Street Circuit", "snap", "valencia-1"),
    # ---- airfields and demolished circuits
    "sebring": osm("Sebring International Raceway", "registered", "sebring-1",
                   note="1959 airfield layout. Only about half of the old runways and roads still exist to check it."),
    "zeltweg": osm("Zeltweg Air Base#Motorsports", "registered", "zeltweg-1",
                   note="Airfield course marked out on the runway and taxiways; no permanent track to compare with."),
    "avus": osm("AVUS", "avus", "avus-1"),
    "caesars-palace": osm("Caesars Palace Grand Prix", "caesars", "caesars-palace-1"),
    "phoenix": osm("Phoenix Street Circuit", "phoenix", "phoenix-2", soften=6.0,
                   note="1991 layout. The 1989-90 version was slightly longer."),
    "riverside": osm("Riverside International Raceway", "riverside", "riverside-1",
                     length_note="4.9 % short of the official 5,271 m. The map supports about 5.0 km; Turn 9, which was "
                                 "rebuilt in 1969, is the most uncertain part."),
}

# TUMFTM/racetrack-database file for circuits that have measured widths
TUMFTM = {
    "austin": "Austin", "hungaroring": "Budapest", "catalunya": "Catalunya", "hockenheimring": "Hockenheim",
    "melbourne": "Melbourne", "mexico-city": "MexicoCity", "montreal": "Montreal", "monza": "Monza",
    "nurburgring": "Nuerburgring", "bahrain": "Sakhir", "interlagos": "SaoPaulo", "sepang": "Sepang",
    "shanghai": "Shanghai", "silverstone": "Silverstone", "sochi": "Sochi", "spa-francorchamps": "Spa",
    "spielberg": "Spielberg", "suzuka": "Suzuka", "yas-marina": "YasMarina", "zandvoort": "Zandvoort",
}

# Direction where the Wikipedia list gives two answers for different years
DIRECTION = {"kyalami": "anticlockwise", "buenos-aires": "clockwise"}

# Turn counts that differ between the list and the circuit article (article value)
TURNS_ALT = {"clermont-ferrand": 48, "detroit": 22, "dallas": 23, "aintree": 8, "hanoi": None}

OUTLINE_SPECS = {  # layout: (official length used for the search, way filter, rotation hint, search radius)
    "adelaide-1": (3780, "all", None, 1500), "ain-diab-1": (7618, "all", None, 1500),
    "aintree-1": (4828, "all", None, 1500), "anderstorp-1": (4031, "race", None, 1500),
    "bremgarten-1": (7208, "any", None, 1300),
    "clermont-ferrand-1": (8055, "any", None, 1500), "dallas-1": (3901, "all", None, 700),
    "detroit-2": (4023, "all", None, 1500), "dijon-2": (3886, "race", None, 1500),
    "east-london-1": (3920, "all", None, 1500), "estoril-2": (4360, "race", None, 1500),
    "indianapolis-2": (4192, "race", None, 1500), "jarama-2": (3314, "race", None, 1500),
    "jerez-2": (4428, "race", None, 1500), "kyalami-2": (4261, "race", None, 1500),
    "long-beach-3": (3275, "all", None, 1500), "monsanto-1": (5440, "all", None, 2500),
    "montjuic-1": (3791, "all", None, 1500), "nivelles-1": (3724, "all", None, 1500),
    "pedralbes-1": (6316, "all", None, 1500), "pescara-1": (25800, "all", None, 4000),
    "porto-1": (7775, "all", None, 1500), "reims-2": (8302, "all", None, 1500),
    "rouen-2": (6542, "all", None, 1500), "sebring-1": (8356, "any", None, 1500),
    "valencia-1": (5419, "all", None, 1500), "yeongam-1": (5615, "race", None, 1500),
    "zeltweg-1": (3186, "any", None, 1200), "zolder-2": (4262, "race", None, 1500),
}
