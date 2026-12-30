from unicodedata import normalize

from gatherx.modules.activities.schemas import TagLabels, TagView

_Label = tuple[str, str, str, str]
_CATEGORY_TAGS: dict[str, tuple[_Label, ...]] = {
    "sports": (
        ("badminton", "Badminton", "羽毛球", "Badminton"),
        ("basketball", "Basketball", "篮球", "Bola keranjang"),
        ("volleyball", "Volleyball", "排球", "Bola tampar"),
        ("futsal", "Futsal", "室内五人足球", "Futsal"),
        ("football", "Football", "足球", "Bola sepak"),
        ("table-tennis", "Table tennis", "乒乓球", "Ping pong"),
        ("pickleball", "Pickleball", "匹克球", "Pickleball"),
        ("tennis", "Tennis", "网球", "Tenis"),
        ("swimming", "Swimming", "游泳", "Renang"),
    ),
    "tabletop-games": (
        ("board-games", "Board games", "桌游", "Permainan papan"),
        ("card-games", "Card games", "卡牌游戏", "Permainan kad"),
        ("mahjong", "Mahjong", "麻将", "Mahjong"),
        ("chess", "Chess", "国际象棋", "Catur"),
        ("tabletop-rpg", "Tabletop role-playing", "桌面角色扮演", "Lakon peranan atas meja"),
        ("miniatures", "Miniatures", "微缩模型战棋", "Figura mini"),
        ("puzzles", "Puzzles", "拼图", "Teka susun"),
        ("party-games", "Party games", "聚会游戏", "Permainan parti"),
    ),
    "video-games": (
        ("co-op-games", "Co-op games", "合作游戏", "Permainan kerjasama"),
        ("racing-games", "Racing games", "赛车游戏", "Permainan lumba"),
        ("fighting-games", "Fighting games", "格斗游戏", "Permainan pertarungan"),
        ("strategy-games", "Strategy games", "策略游戏", "Permainan strategi"),
        ("rhythm-games", "Rhythm games", "音游", "Permainan ritma"),
        ("console-games", "Console games", "主机游戏", "Permainan konsol"),
        ("pc-games", "PC games", "电脑游戏", "Permainan komputer"),
        ("mobile-games", "Mobile games", "手游", "Permainan mudah alih"),
    ),
    "outdoor-adventure": (
        ("hiking", "Hiking", "徒步", "Mendaki"),
        ("camping", "Camping", "露营", "Perkhemahan"),
        ("cycling", "Cycling", "骑行", "Berbasikal"),
        ("kayaking", "Kayaking", "皮划艇", "Berkayak"),
        ("climbing", "Climbing", "攀岩", "Panjat tebing"),
        ("orienteering", "Orienteering", "定向越野", "Orienteering"),
        ("birdwatching", "Birdwatching", "观鸟", "Memerhati burung"),
        ("nature-walk", "Nature walk", "自然漫步", "Jalan alam"),
    ),
    "fitness-wellness": (
        ("running", "Running", "跑步", "Larian"),
        ("walking", "Walking", "健走", "Berjalan kaki"),
        ("strength-training", "Strength training", "力量训练", "Latihan kekuatan"),
        ("bodyweight", "Bodyweight exercise", "自重训练", "Senaman berat badan"),
        ("circuit-training", "Circuit training", "循环训练", "Latihan litar"),
        ("dance-fitness", "Dance fitness", "健身舞", "Senaman tarian"),
        ("jump-rope", "Jump rope", "跳绳", "Lompat tali"),
        ("stretching", "Stretching", "拉伸", "Regangan"),
        ("yoga", "Yoga", "瑜伽", "Yoga"),
    ),
    "music-performance": (
        ("karaoke", "Karaoke", "卡拉 OK", "Karaoke"),
        ("jam-session", "Jam session", "音乐即兴合奏", "Sesi jamming"),
        ("live-music", "Live music", "现场音乐", "Muzik langsung"),
        ("choir", "Choir", "合唱", "Koir"),
        ("open-mic", "Open mic", "开放麦", "Mikrofon terbuka"),
        ("theatre", "Theatre", "戏剧", "Teater"),
        ("improv", "Improvisation", "即兴表演", "Improvisasi"),
        ("dance-performance", "Dance performance", "舞蹈表演", "Persembahan tarian"),
    ),
    "arts-crafts": (
        ("drawing", "Drawing", "素描", "Melukis"),
        ("painting", "Painting", "绘画", "Seni catan"),
        ("pottery", "Pottery", "陶艺", "Tembikar"),
        ("knitting", "Knitting", "编织", "Mengait"),
        ("origami", "Origami", "折纸", "Origami"),
        ("paper-crafts", "Paper crafts", "纸艺", "Kraf kertas"),
        ("photography", "Photography", "摄影", "Fotografi"),
        ("woodworking", "Woodworking", "木工", "Kerja kayu"),
    ),
    "food-drink": (
        ("cooking", "Cooking", "烹饪", "Memasak"),
        ("baking", "Baking", "烘焙", "Membuat kek dan roti"),
        ("coffee", "Coffee", "咖啡", "Kopi"),
        ("tea", "Tea", "茶饮", "Teh"),
        ("food-market", "Food market", "美食市集", "Pasar makanan"),
        ("potluck", "Potluck", "自带菜聚餐", "Jamuan bawa hidangan"),
        ("dessert", "Dessert", "甜点", "Pencuci mulut"),
        ("street-food", "Street food", "街头美食", "Makanan jalanan"),
    ),
    "learning-workshops": (
        ("coding", "Coding", "编程", "Pengaturcaraan"),
        ("language-exchange", "Language exchange", "语言交流", "Pertukaran bahasa"),
        ("writing", "Writing", "写作", "Penulisan"),
        ("robotics", "Robotics", "机器人", "Robotik"),
        ("public-speaking", "Public speaking", "公众演讲", "Pengucapan awam"),
        ("maker-workshop", "Maker workshop", "创客工作坊", "Bengkel reka cipta"),
        ("study-group", "Study group", "学习小组", "Kumpulan belajar"),
        ("design-workshop", "Design workshop", "设计工作坊", "Bengkel reka bentuk"),
    ),
    "social-meetups": (
        ("coffee-chat", "Coffee chat", "咖啡闲聊", "Sembang kopi"),
        ("book-club", "Book club", "读书会", "Kelab buku"),
        ("networking", "Networking", "交流聚会", "Rangkaian kenalan"),
        ("picnic", "Picnic", "野餐", "Berkelah"),
        ("film-club", "Film club", "电影交流", "Kelab filem"),
        ("quiz-night", "Quiz night", "问答之夜", "Malam kuiz"),
        ("swap-meet", "Swap meet", "物品交换会", "Pertemuan tukar barang"),
        ("discussion", "Discussion", "讨论会", "Perbincangan"),
    ),
    "volunteering": (
        ("clean-up", "Clean-up", "清洁行动", "Aktiviti pembersihan"),
        ("community-garden", "Community garden", "社区园艺", "Kebun komuniti"),
        ("repair-cafe", "Repair café", "修理咖啡馆", "Kafe pembaikan"),
        ("food-packing", "Food packing", "食品打包", "Pembungkusan makanan"),
        ("donation-sorting", "Donation sorting", "捐赠物品分类", "Pengasingan sumbangan"),
        ("tree-planting", "Tree planting", "植树", "Penanaman pokok"),
        ("event-support", "Event support", "活动协助", "Sokongan acara"),
        ("recycling-drive", "Recycling drive", "回收活动", "Kempen kitar semula"),
    ),
    "culture-trips": (
        ("museum", "Museum", "博物馆", "Muzium"),
        ("gallery", "Gallery", "美术馆", "Galeri"),
        ("heritage-walk", "Heritage walk", "文化遗产漫步", "Jelajah warisan"),
        ("architecture", "Architecture", "建筑", "Seni bina"),
        ("exhibition", "Exhibition", "展览", "Pameran"),
        ("city-tour", "City tour", "城市游览", "Lawatan bandar"),
        ("day-trip", "Day trip", "一日游", "Lawatan sehari"),
        ("local-history", "Local history", "地方历史", "Sejarah tempatan"),
    ),
}
_COMMON_TAGS: tuple[_Label, ...] = (
    ("indoors", "Indoors", "室内", "Dalam bangunan"),
    ("outdoors", "Outdoors", "户外", "Luar bangunan"),
    ("small-group", "Small group", "小组活动", "Kumpulan kecil"),
    ("equipment-provided", "Equipment provided", "提供器材", "Peralatan disediakan"),
    ("bring-your-own", "Bring your own equipment", "自带器材", "Bawa peralatan sendiri"),
)


def _tag(categories: list[str], label: _Label) -> TagView:
    code, english, chinese, malay = label
    return TagView(
        code=code,
        categories=categories,
        labels=TagLabels.model_validate({"en": english, "zh-CN": chinese, "ms": malay}),
    )


CATALOG = tuple(
    _tag([category], label) for category, labels in _CATEGORY_TAGS.items() for label in labels
) + tuple(_tag(list(_CATEGORY_TAGS), label) for label in _COMMON_TAGS)
_TAGS = {tag.code: tag for tag in CATALOG}


def is_known(code: str) -> bool:
    return code in _TAGS


def applies_to(code: str, category: str) -> bool:
    tag = _TAGS.get(code)
    return tag is not None and category in tag.categories


def _normalized(text: str) -> str:
    return " ".join(normalize("NFKC", text).casefold().replace("-", " ").split())


def matching_codes(query: str) -> list[str]:
    term = _normalized(query)
    if not term:
        return []
    chinese = set()
    exact = set()
    prefixes = set()
    for tag in CATALOG:
        if term in _normalized(tag.labels.zh_cn):
            chinese.add(tag.code)
        for alias in (tag.code, tag.labels.en, tag.labels.ms):
            label = _normalized(alias)
            if term == label:
                exact.add(tag.code)
            elif f" {term}" in f" {label}":
                prefixes.add(tag.code)
    # An exact tag, such as Tea, wins over longer aliases such as the Malay Teater.
    return sorted(chinese | (exact or prefixes))
