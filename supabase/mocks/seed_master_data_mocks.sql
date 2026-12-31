-- ============================================================================
-- RevLog 2.0 — Mock Seed Data: Products (50), Dealers (50), Transporters (50)
-- ============================================================================
-- Usage:
--   1. Run directly in the Supabase SQL Editor (or via `psql`).
--   2. By default, this script targets the first APPROVED brand in `public.brands`.
--      To target a specific brand, set `v_target_brand_id` below to its UUID.
--   3. If the target brand does not yet have active metadata for REGION,
--      PRODUCT_TYPE, PRODUCT_GROUP, or PRODUCT_CATEGORY, sensible defaults are
--      seeded automatically so all UUID foreign keys remain valid.
--   4. Safe to re-run (idempotent via conflict checks on code, email, and phone).
-- ============================================================================

BEGIN;

DO $$
DECLARE
  -- Optional: paste a specific brand UUID here (leave NULL to auto-pick the first APPROVED brand)
  v_target_brand_id       UUID := NULL;
  v_brand_id              UUID;
  v_brand_name            TEXT;

  v_region_ids            UUID[];
  v_product_type_ids      UUID[];
  v_product_group_ids     UUID[];
  v_product_category_ids  UUID[];

  v_region_count          INT;
  v_type_count            INT;
  v_group_count           INT;
  v_cat_count             INT;

  v_rec                   RECORD;
  v_trn_regions           UUID[];
  v_trn_user_id           UUID;
  v_inserted_products     INT := 0;
  v_inserted_dealers      INT := 0;
  v_inserted_transporters INT := 0;
  v_row_count             INT := 0;
BEGIN
  -- --------------------------------------------------------------------------
  -- 1. Resolve Target Brand
  -- --------------------------------------------------------------------------
  IF v_target_brand_id IS NOT NULL THEN
    SELECT id, name
    INTO v_brand_id, v_brand_name
    FROM public.brands
    WHERE id = v_target_brand_id;

    IF v_brand_id IS NULL THEN
      RAISE EXCEPTION 'Target brand_id % was not found in public.brands.', v_target_brand_id;
    END IF;
  ELSE
    SELECT id, name
    INTO v_brand_id, v_brand_name
    FROM public.brands
    WHERE status = 'APPROVED'
    ORDER BY created_at ASC, id ASC
    LIMIT 1;

    IF v_brand_id IS NULL THEN
      RAISE EXCEPTION 'No APPROVED brand found in public.brands. Onboard and approve a brand first, or set v_target_brand_id.';
    END IF;
  END IF;

  -- --------------------------------------------------------------------------
  -- 2. Ensure Required Custom Metadata Exists (Uses Existing Brand Metadata First)
  -- --------------------------------------------------------------------------
  IF NOT EXISTS (
    SELECT 1 FROM public.custom_metadata
    WHERE brand_id = v_brand_id AND meta_key = 'REGION' AND is_active = true
  ) THEN
    INSERT INTO public.custom_metadata (brand_id, meta_key, meta_value, description, is_active)
    VALUES
      (v_brand_id, 'REGION', 'North',      'Northern India regional hub',      true),
      (v_brand_id, 'REGION', 'South',      'Southern India regional hub',      true),
      (v_brand_id, 'REGION', 'East',       'Eastern India regional hub',       true),
      (v_brand_id, 'REGION', 'West',       'Western India regional hub',       true),
      (v_brand_id, 'REGION', 'Central',    'Central India regional hub',       true),
      (v_brand_id, 'REGION', 'North-East', 'North-Eastern India regional hub', true)
    ON CONFLICT DO NOTHING;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.custom_metadata
    WHERE brand_id = v_brand_id AND meta_key = 'PRODUCT_TYPE' AND is_active = true
  ) THEN
    INSERT INTO public.custom_metadata (brand_id, meta_key, meta_value, description, is_active)
    VALUES
      (v_brand_id, 'PRODUCT_TYPE', 'Major Appliances', 'Large home and commercial appliances', true),
      (v_brand_id, 'PRODUCT_TYPE', 'Small Appliances', 'Countertop and portable appliances',   true),
      (v_brand_id, 'PRODUCT_TYPE', 'Electronics',      'Consumer electronics and displays',    true),
      (v_brand_id, 'PRODUCT_TYPE', 'Power Systems',    'Inverters, UPS, and battery packs',    true),
      (v_brand_id, 'PRODUCT_TYPE', 'Accessories',      'Spares, mounts, and peripherals',      true)
    ON CONFLICT DO NOTHING;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.custom_metadata
    WHERE brand_id = v_brand_id AND meta_key = 'PRODUCT_GROUP' AND is_active = true
  ) THEN
    INSERT INTO public.custom_metadata (brand_id, meta_key, meta_value, description, is_active)
    VALUES
      (v_brand_id, 'PRODUCT_GROUP', 'Consumer',   'Retail and household product line',      true),
      (v_brand_id, 'PRODUCT_GROUP', 'Commercial', 'Commercial and hospitality grade line',  true),
      (v_brand_id, 'PRODUCT_GROUP', 'Enterprise', 'B2B and institutional deployments',      true),
      (v_brand_id, 'PRODUCT_GROUP', 'OEM',        'Original equipment partner assemblies',  true)
    ON CONFLICT DO NOTHING;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.custom_metadata
    WHERE brand_id = v_brand_id AND meta_key = 'PRODUCT_CATEGORY' AND is_active = true
  ) THEN
    INSERT INTO public.custom_metadata (brand_id, meta_key, meta_value, description, is_active)
    VALUES
      (v_brand_id, 'PRODUCT_CATEGORY', 'Cooling & HVAC',    'ACs, refrigerators, and air coolers', true),
      (v_brand_id, 'PRODUCT_CATEGORY', 'Laundry Care',      'Washing machines and dryers',         true),
      (v_brand_id, 'PRODUCT_CATEGORY', 'Kitchen Tech',      'Microwaves, chimneys, and purifiers', true),
      (v_brand_id, 'PRODUCT_CATEGORY', 'Audio & Display',   'Smart TVs, soundbars, and monitors',  true),
      (v_brand_id, 'PRODUCT_CATEGORY', 'Power & Backup',    'UPS, stabilizers, and solar packs',   true),
      (v_brand_id, 'PRODUCT_CATEGORY', 'Smart Lighting',    'LED panels, battens, and fixtures',   true)
    ON CONFLICT DO NOTHING;
  END IF;

  SELECT array_agg(id ORDER BY meta_value ASC) INTO v_region_ids
  FROM public.custom_metadata
  WHERE brand_id = v_brand_id AND meta_key = 'REGION' AND is_active = true;

  SELECT array_agg(id ORDER BY meta_value ASC) INTO v_product_type_ids
  FROM public.custom_metadata
  WHERE brand_id = v_brand_id AND meta_key = 'PRODUCT_TYPE' AND is_active = true;

  SELECT array_agg(id ORDER BY meta_value ASC) INTO v_product_group_ids
  FROM public.custom_metadata
  WHERE brand_id = v_brand_id AND meta_key = 'PRODUCT_GROUP' AND is_active = true;

  SELECT array_agg(id ORDER BY meta_value ASC) INTO v_product_category_ids
  FROM public.custom_metadata
  WHERE brand_id = v_brand_id AND meta_key = 'PRODUCT_CATEGORY' AND is_active = true;

  v_region_count := COALESCE(array_length(v_region_ids, 1), 0);
  v_type_count   := COALESCE(array_length(v_product_type_ids, 1), 0);
  v_group_count  := COALESCE(array_length(v_product_group_ids, 1), 0);
  v_cat_count    := COALESCE(array_length(v_product_category_ids, 1), 0);

  IF v_region_count = 0 THEN
    RAISE EXCEPTION 'Unable to resolve active REGION metadata for brand %.', v_brand_id;
  END IF;

  -- --------------------------------------------------------------------------
  -- 3. Seed 50 Mock Products (`PRD-1001` .. `PRD-1050`)
  -- --------------------------------------------------------------------------
  FOR v_rec IN
    SELECT *
    FROM (VALUES
      (1,  'PRD-1001', 'AeroCool Split AC 1.5T Inverter',       '5-star dual-inverter split air conditioner with copper condenser',     42990.00, true,  24, '84151010', 38.5),
      (2,  'PRD-1002', 'AeroCool Split AC 2.0T Heavy Duty',     'High-ambient 2-ton inverter AC for commercial offices',                56490.00, true,  24, '84151010', 46.0),
      (3,  'PRD-1003', 'FrostGuard Double Door Fridge 340L',    'Convertible frost-free double door refrigerator with smart sensor',    34990.00, true,  12, '84182100', 61.0),
      (4,  'PRD-1004', 'FrostGuard Side-by-Side Fridge 580L',   'Inverter side-by-side refrigerator with water dispenser',              68990.00, true,  24, '84182100', 94.0),
      (5,  'PRD-1005', 'BreezeMax Desert Air Cooler 70L',       'Honeycomb pad desert cooler with ice chamber and remote',              12490.00, true,  12, '84796000', 18.2),
      (6,  'PRD-1006', 'SpinPro Front Load Washer 8kg',         'Direct-drive 8kg front-load washing machine with steam wash',          33490.00, true,  24, '84501100', 64.0),
      (7,  'PRD-1007', 'SpinPro Top Load Washer 7kg',           'Fully automatic top-load washer with stainless steel drum',            18990.00, true,  24, '84501100', 34.5),
      (8,  'PRD-1008', 'DrySwift Heat Pump Dryer 8kg',          'Energy-efficient 8kg condenser tumble dryer',                          41990.00, true,  24, '84512100', 49.0),
      (9,  'PRD-1009', 'ChefWave Convection Microwave 32L',     '32L stainless steel convection microwave with auto-cook menus',        16490.00, true,  12, '85165000', 17.8),
      (10, 'PRD-1010', 'ChefWave Solo Microwave 20L',           'Compact 20L solo microwave oven for everyday reheating',                6990.00, true,  12, '85165000', 11.4),
      (11, 'PRD-1011', 'PureFlow RO+UV Water Purifier 10L',     '7-stage RO+UV+mineral water purifier with TDS controller',             14990.00, true,  12, '84212110',  9.2),
      (12, 'PRD-1012', 'PureFlow Under-Sink RO Purifier',       'Compact under-counter RO purifier with pressurized faucet',            19990.00, true,  12, '84212110', 10.5),
      (13, 'PRD-1013', 'SmokeFree Auto-Clean Chimney 60cm',     'Filterless 1200 m3/hr curved glass kitchen chimney',                   15490.00, true,  24, '84146000', 16.0),
      (14, 'PRD-1014', 'SmokeFree Island Chimney 90cm',         '90cm stainless steel island hood with gesture control',                31990.00, true,  24, '84146000', 24.0),
      (15, 'PRD-1015', 'HeatCraft Induction Cooktop 2100W',     'Micro-crystal glass induction cooktop with preset Indian menus',        3490.00, true,  12, '85166000',  2.6),
      (16, 'PRD-1016', 'HeatCraft 4-Burner Built-In Hob',       'Tempered glass auto-ignition 4-burner brass gas hob',                  17990.00, true,  24, '73211110', 13.8),
      (17, 'PRD-1017', 'VisionMax 4K QLED Smart TV 55-Inch',    '55-inch 4K UHD QLED Android TV with Dolby Vision & Atmos',             49990.00, true,  24, '85287217', 16.5),
      (18, 'PRD-1018', 'VisionMax 4K LED Smart TV 43-Inch',     '43-inch 4K frameless smart LED TV with voice remote',                  27990.00, true,  12, '85287217',  9.8),
      (19, 'PRD-1019', 'VisionMax 4K QLED Smart TV 65-Inch',    '65-inch flagship 120Hz QLED smart TV for living rooms',                74990.00, true,  24, '85287217', 23.4),
      (20, 'PRD-1020', 'SonicBar 5.1ch Dolby Soundbar 450W',    'Wireless subwoofer and dual rear satellite home theater bar',          21990.00, true,  12, '85182200',  8.9),
      (21, 'PRD-1021', 'SonicBar 2.1ch Compact Soundbar 160W',  'Bluetooth 5.3 HDMI-ARC soundbar with wired subwoofer',                  8990.00, true,  12, '85182200',  4.7),
      (22, 'PRD-1022', 'ProView 27-Inch QHD IPS Monitor',       '27-inch 1440p USB-C 65W PD ergonomic business monitor',                22490.00, true,  36, '85285200',  6.2),
      (23, 'PRD-1023', 'ProView 34-Inch Ultrawide Monitor',     '34-inch curved WQHD productivity monitor with KVM switch',             38990.00, true,  36, '85285200',  8.4),
      (24, 'PRD-1024', 'VoltShield Sine Wave Inverter 1100VA',  'Pure sine wave home UPS with fast battery charging',                    7490.00, true,  24, '85044090', 11.2),
      (25, 'PRD-1025', 'VoltShield Online UPS 3kVA',            'Double-conversion online UPS for servers and medical labs',            36990.00, true,  24, '85044090', 28.0),
      (26, 'PRD-1026', 'VoltShield Tubular Battery 150Ah',      'Deep-cycle tall tubular inverter battery with water level gauge',      14290.00, true,  36, '85072000', 54.0),
      (27, 'PRD-1027', 'VoltShield Voltage Stabilizer 4kVA',    'Digital wall-mount voltage stabilizer for 1.5T/2T ACs',                 3890.00, true,  36, '85044090',  6.8),
      (28, 'PRD-1028', 'SunPeak Hybrid Solar Inverter 5kW',     'MPPT 5kW hybrid solar inverter with Wi-Fi telemetry',                  62990.00, true,  60, '85044090', 24.5),
      (29, 'PRD-1029', 'LumaSmart 24W Recessed LED Panel',      'Tunable white 24W recessed ceiling LED panel (Pack of 2)',              1890.00, true,  24, '94054090',  1.1),
      (30, 'PRD-1030', 'LumaSmart 20W Smart LED Batten',        'Wi-Fi app-controlled 20W linear LED batten with dimming',                990.00, true,  24, '94054090',  0.6),
      (31, 'PRD-1031', 'LumaSmart 100W Industrial High-Bay',    'IP65 100W warehouse UFO high-bay LED luminaire',                        4990.00, true,  36, '94054090',  3.4),
      (32, 'PRD-1032', 'LumaSmart 50W Outdoor Floodlight',      'Surge-protected IP66 die-cast aluminum LED floodlight',                 2490.00, true,  24, '94054090',  1.9),
      (33, 'PRD-1033', 'AirPure HEPA-13 Air Purifier',          'True HEPA-13 air purifier covering up to 550 sq ft with AQI display',  15990.00, true,  24, '84213990',  6.4),
      (34, 'PRD-1034', 'AirPure Replacement HEPA Filter Kit',   'Genuine HEPA-13 + activated carbon replacement filter cartridge',       2890.00, true,   6, '84219900',  0.9),
      (35, 'PRD-1035', 'WarmCore Storage Water Heater 25L',     '5-star glass-lined 25L vertical storage geyser with 8-bar rating',     10990.00, true,  24, '85161000', 13.2),
      (36, 'PRD-1036', 'WarmCore Instant Water Heater 3L',      '3kW compact instant geyser for kitchen and utility sinks',              3990.00, true,  24, '85161000',  3.1),
      (37, 'PRD-1037', 'CleanBot Lidar Robot Vacuum',           'Self-mapping Lidar robotic vacuum and wet mop with dock',              29990.00, true,  12, '85081100',  5.8),
      (38, 'PRD-1038', 'CleanBot Cordless Stick Vacuum',        '25kPa cyclonic cordless stick vacuum with motorized brush',            14490.00, true,  12, '85081100',  3.2),
      (39, 'PRD-1039', 'BrewMaster Espresso Coffee Maker',      '15-bar pump espresso and cappuccino maker with steam wand',            13990.00, true,  12, '85167100',  4.6),
      (40, 'PRD-1040', 'BlendPro Mixer Grinder 1000W',          'Heavy-duty 1000W copper motor mixer grinder with 4 SS jars',            5490.00, true,  24, '85094010',  4.9),
      (41, 'PRD-1041', 'CrispAir Digital Air Fryer 6.5L',       '6.5L rapid-air digital fryer with viewing window',                      7990.00, true,  12, '85166000',  5.4),
      (42, 'PRD-1042', 'SteamGlide Garment Steamer 1800W',      'Standing garment steamer with 1.8L detachable water tank',              6490.00, true,  12, '85164000',  4.2),
      (43, 'PRD-1043', 'DishSpark 14-Place Dishwasher',         'Freestanding 14-place stainless steel dishwasher with sanitize cycle', 39990.00, true,  24, '84221100', 44.0),
      (44, 'PRD-1044', 'SilentSpin BLDC Ceiling Fan 1200mm',    '28W brushless DC ceiling fan with RF remote and boost mode',            3690.00, true,  36, '84145120',  4.1),
      (45, 'PRD-1045', 'SilentSpin Pedestal Fan 400mm',         'High-speed 400mm oscillating pedestal fan with timer',                  2990.00, true,  24, '84145130',  6.0),
      (46, 'PRD-1046', 'MountPro Heavy Duty TV Wall Bracket',   'Swivel and tilt steel wall mount for 43-inch to 75-inch TVs',           2190.00, true,  12, '83024110',  4.5),
      (47, 'PRD-1047', 'AeroCool AC Copper Installation Kit',   '3-meter insulated copper piping and drain kit for split ACs',           2450.00, false,  6, '74111000',  2.8),
      (48, 'PRD-1048', 'FrostGuard Legacy Single Door 190L',    'Discontinued 190L direct-cool single door refrigerator model',         15990.00, false, 12, '84182900', 36.0),
      (49, 'PRD-1049', 'VisionMax Full HD LED TV 32-Inch',      'Discontinued 32-inch non-smart FHD LED television',                    13490.00, false, 12, '85287217',  5.1),
      (50, 'PRD-1050', 'VoltShield Surge Protector 6-Socket',   '6-outlet 16A heavy-duty spike guard with master breaker',                890.00, false, 12, '85364900',  0.7)
    ) AS t(idx, code, name, description, price, status, warranty_months, hsn_code, weight_kg)
  LOOP
    INSERT INTO public.products (
      brand_id,
      code,
      name,
      description,
      price,
      status,
      product_type_id,
      product_group_id,
      product_category_id,
      extra_attrs
    )
    VALUES (
      v_brand_id,
      v_rec.code,
      v_rec.name,
      v_rec.description,
      v_rec.price,
      v_rec.status,
      CASE WHEN v_type_count  > 0 THEN v_product_type_ids[((v_rec.idx - 1) % v_type_count) + 1]     ELSE NULL END,
      CASE WHEN v_group_count > 0 THEN v_product_group_ids[((v_rec.idx - 1) % v_group_count) + 1]   ELSE NULL END,
      CASE WHEN v_cat_count   > 0 THEN v_product_category_ids[((v_rec.idx - 1) % v_cat_count) + 1]  ELSE NULL END,
      jsonb_build_object(
        'warranty_months', v_rec.warranty_months,
        'hsn_code',        v_rec.hsn_code,
        'weight_kg',       v_rec.weight_kg
      )
    )
    ON CONFLICT DO NOTHING;

    GET DIAGNOSTICS v_row_count = ROW_COUNT;
    v_inserted_products := v_inserted_products + v_row_count;
  END LOOP;

  -- --------------------------------------------------------------------------
  -- 4. Seed 50 Mock Dealers (`DLR-1001` .. `DLR-1050`)
  -- --------------------------------------------------------------------------
  FOR v_rec IN
    SELECT *
    FROM (VALUES
      (1,  'DLR-1001', 'Rajesh Sharma',      'Apex Home Appliances Pvt Ltd',       'Distributor',                'Tier-1',           'dealer1001@revlog-mock.example', '+91-9810010001', 'Plot 14, Okhla Industrial Area Phase II, New Delhi 110020'),
      (2,  'DLR-1002', 'Priya Nair',         'Malabar Electro World',              'Retailer',                   'Key Account',      'dealer1002@revlog-mock.example', '+91-9810010002', '42 MG Road, Ernakulam, Kochi, Kerala 682016'),
      (3,  'DLR-1003', 'Vikram Deshmukh',    'Sahyadri Consumer Durables',         'Wholesaler',                 'Tier-1',           'dealer1003@revlog-mock.example', '+91-9810010003', 'Unit 8, Chakan MIDC Phase I, Pune, Maharashtra 410501'),
      (4,  'DLR-1004', 'Ananya Chatterjee',  'Bengal Prime Distributors',          'Distributor',                'Tier-1',           'dealer1004@revlog-mock.example', '+91-9810010004', '19 Salt Lake Sector V, Kolkata, West Bengal 700091'),
      (5,  'DLR-1005', 'Suresh Reddy',       'Deccan Digital Mart',                'Retailer',                   'Tier-2',           'dealer1005@revlog-mock.example', '+91-9810010005', '88 Banjara Hills Road No 12, Hyderabad, Telangana 500034'),
      (6,  'DLR-1006', 'Meera Krishnan',     'Cauvery Electronics & Spares',       'Authorized Service Partner', 'Regional Partner', 'dealer1006@revlog-mock.example', '+91-9810010006', '105 Anna Salai, Guindy, Chennai, Tamil Nadu 600032'),
      (7,  'DLR-1007', 'Amitabh Patel',      'Saurashtra Trade House',             'Wholesaler',                 'Tier-1',           'dealer1007@revlog-mock.example', '+91-9810010007', '27 SG Highway, Prahlad Nagar, Ahmedabad, Gujarat 380015'),
      (8,  'DLR-1008', 'Kavita Joshi',       'Vindhya Commercial Systems',         'Distributor',                'Enterprise',       'dealer1008@revlog-mock.example', '+91-9810010008', '61 Vijay Nagar Square, Indore, Madhya Pradesh 452010'),
      (9,  'DLR-1009', 'Harpreet Singh',     'Sutlej Appliance Hub',               'Franchise',                  'Tier-2',           'dealer1009@revlog-mock.example', '+91-9810010009', '12 Ferozepur Road, Ludhiana, Punjab 141001'),
      (10, 'DLR-1010', 'Deepak Verma',       'Ganga Valley Traders',               'Wholesaler',                 'Tier-2',           'dealer1010@revlog-mock.example', '+91-9810010010', '34 Gomti Nagar Vibhuti Khand, Lucknow, Uttar Pradesh 226010'),
      (11, 'DLR-1011', 'Neha Kulkarni',      'Konkan Retail Ventures',             'Retailer',                   'Key Account',      'dealer1011@revlog-mock.example', '+91-9810010011', '73 Andheri East MIDC Central Rd, Mumbai, Maharashtra 400093'),
      (12, 'DLR-1012', 'Arjun Menon',        'Silicon Valley Durables',            'Distributor',                'Tier-1',           'dealer1012@revlog-mock.example', '+91-9810010012', '210 Outer Ring Road, Mahadevapura, Bengaluru, Karnataka 560048'),
      (13, 'DLR-1013', 'Ritu Agarwal',       'Pink City Electro Plaza',            'Retailer',                   'Tier-2',           'dealer1013@revlog-mock.example', '+91-9810010013', '56 Tonk Road, Malviya Nagar, Jaipur, Rajasthan 302017'),
      (14, 'DLR-1014', 'Manoj Tiwari',       'Kalinga Home Solutions',             'Distributor',                'Regional Partner', 'dealer1014@revlog-mock.example', '+91-9810010014', '9 Patia Industrial Estate, Bhubaneswar, Odisha 751024'),
      (15, 'DLR-1015', 'Sangeeta Bora',      'Brahmaputra Appliance Center',       'Franchise',                  'Regional Partner', 'dealer1015@revlog-mock.example', '+91-9810010015', '44 GS Road, Dispur, Guwahati, Assam 781005'),
      (16, 'DLR-1016', 'Prashant Rao',       'Coastal Andhra Electronics',         'Wholesaler',                 'Tier-2',           'dealer1016@revlog-mock.example', '+91-9810010016', '18 Dwaraka Nagar, Visakhapatnam, Andhra Pradesh 530016'),
      (17, 'DLR-1017', 'Shalini Gupta',      'Noida Tech & Appliances',            'Retailer',                   'Key Account',      'dealer1017@revlog-mock.example', '+91-9810010017', 'B-45 Sector 63, Noida, Uttar Pradesh 201301'),
      (18, 'DLR-1018', 'Karthik Subramanian','Kongu Modern Appliances',            'Distributor',                'Tier-1',           'dealer1018@revlog-mock.example', '+91-9810010018', '112 Avinashi Road, Peelamedu, Coimbatore, Tamil Nadu 641004'),
      (19, 'DLR-1019', 'Farhan Siddiqui',    'Nizamabad Trade Links',              'Wholesaler',                 'Tier-2',           'dealer1019@revlog-mock.example', '+91-9810010019', '77 Begumpet Main Road, Secunderabad, Telangana 500016'),
      (20, 'DLR-1020', 'Pooja Malhotra',     'Tricity Lifestyle Durables',         'Franchise',                  'Key Account',      'dealer1020@revlog-mock.example', '+91-9810010020', 'SCO 24, Sector 17E, Chandigarh 160017'),
      (21, 'DLR-1021', 'Nitin Bansal',       'Aravalli Commercial Mart',           'Distributor',                'Enterprise',       'dealer1021@revlog-mock.example', '+91-9810010021', 'Plot 301, Udyog Vihar Phase IV, Gurugram, Haryana 122015'),
      (22, 'DLR-1022', 'Divya Shetty',       'Karavali Electro Hub',               'Retailer',                   'Tier-2',           'dealer1022@revlog-mock.example', '+91-9810010022', '15 KS Rao Road, Hampankatta, Mangaluru, Karnataka 575001'),
      (23, 'DLR-1023', 'Rohan Gokhale',      'Vidarbha Power & Appliances',        'Authorized Service Partner', 'Regional Partner', 'dealer1023@revlog-mock.example', '+91-9810010023', '89 Wardha Road, Sitabuldi, Nagpur, Maharashtra 440012'),
      (24, 'DLR-1024', 'Sunita Mishra',      'Magadh Retail Syndicate',            'Wholesaler',                 'Tier-2',           'dealer1024@revlog-mock.example', '+91-9810010024', '23 Boring Road Crossing, Patna, Bihar 800001'),
      (25, 'DLR-1025', 'Gaurav Saxena',      'Narmada Electro Distributors',       'Distributor',                'Tier-1',           'dealer1025@revlog-mock.example', '+91-9810010025', '48 MP Nagar Zone II, Bhopal, Madhya Pradesh 462011'),
      (26, 'DLR-1026', 'Lakshmi Narayanan',  'Madurai Prime Durables',             'Retailer',                   'Tier-2',           'dealer1026@revlog-mock.example', '+91-9810010026', '64 West Masi Street, Madurai, Tamil Nadu 625001'),
      (27, 'DLR-1027', 'Bhavesh Shah',       'Diamond City Appliances',            'Wholesaler',                 'Tier-1',           'dealer1027@revlog-mock.example', '+91-9810010027', '92 Ring Road, Majura Gate, Surat, Gujarat 395002'),
      (28, 'DLR-1028', 'Swati Deshpande',    'Godavari Home & Office Tech',        'Franchise',                  'Tier-2',           'dealer1028@revlog-mock.example', '+91-9810010028', '31 College Road, Nashik, Maharashtra 422005'),
      (29, 'DLR-1029', 'Siddharth Bose',     'Hooghly Commercial Systems',         'Distributor',                'Enterprise',       'dealer1029@revlog-mock.example', '+91-9810010029', '14 GT Road, Bally, Howrah, West Bengal 711201'),
      (30, 'DLR-1030', 'Alok Srivastava',    'Awadh Electro Corporation',          'Authorized Service Partner', 'Regional Partner', 'dealer1030@revlog-mock.example', '+91-9810010030', '52 Mall Road, Civil Lines, Kanpur, Uttar Pradesh 208001'),
      (31, 'DLR-1031', 'Preeti Chauhan',     'Doon Valley Appliance House',        'Retailer',                   'Tier-2',           'dealer1031@revlog-mock.example', '+91-9810010031', '78 Rajpur Road, Dehradun, Uttarakhand 248001'),
      (32, 'DLR-1032', 'Venu Gopal',         'Mysuru Heritage Electronics',        'Retailer',                   'Tier-2',           'dealer1032@revlog-mock.example', '+91-9810010032', '29 Sayyaji Rao Road, Mysuru, Karnataka 570001'),
      (33, 'DLR-1033', 'Kiranmayi Das',      'Chota Nagpur Trade Mart',            'Wholesaler',                 'Regional Partner', 'dealer1033@revlog-mock.example', '+91-9810010033', '16 Main Road, Hindpiri, Ranchi, Jharkhand 834001'),
      (34, 'DLR-1034', 'Tarun Kapoor',       'Jammu & Kangra Electro',             'Distributor',                'Regional Partner', 'dealer1034@revlog-mock.example', '+91-9810010034', '40 Residency Road, Jammu, J&K 180001'),
      (35, 'DLR-1035', 'Anjali Menon',       'Travancore Smart Living',            'Franchise',                  'Key Account',      'dealer1035@revlog-mock.example', '+91-9810010035', '81 Pattom Palace Rd, Thiruvananthapuram, Kerala 695004'),
      (36, 'DLR-1036', 'Jignesh Mehta',      'Baroda Industrial Durables',         'Distributor',                'Enterprise',       'dealer1036@revlog-mock.example', '+91-9810010036', '55 Alkapuri RC Dutt Road, Vadodara, Gujarat 390007'),
      (37, 'DLR-1037', 'Rameshwar Yadav',    'Chhattisgarh Electro Plaza',         'Wholesaler',                 'Tier-2',           'dealer1037@revlog-mock.example', '+91-9810010037', '22 GE Road, Telibandha, Raipur, Chhattisgarh 492001'),
      (38, 'DLR-1038', 'Nandini Iyer',       'Trichy Appliance Emporium',          'Retailer',                   'Tier-2',           'dealer1038@revlog-mock.example', '+91-9810010038', '67 Thillai Nagar Main Rd, Tiruchirappalli, Tamil Nadu 620018'),
      (39, 'DLR-1039', 'Abhishek Jain',      'Mewar Electronics Syndicate',        'Franchise',                  'Tier-2',           'dealer1039@revlog-mock.example', '+91-9810010039', '11 Bapu Bazar, Udaipur, Rajasthan 313001'),
      (40, 'DLR-1040', 'Pallavi Sen',        'North Bengal Trade Center',          'Distributor',                'Regional Partner', 'dealer1040@revlog-mock.example', '+91-9810010040', '95 Sevoke Road, Siliguri, West Bengal 734001'),
      (41, 'DLR-1041', 'Sandeep Kulkarni',   'Thane Metro Durables',               'Retailer',                   'Key Account',      'dealer1041@revlog-mock.example', '+91-9810010041', '104 Ghodbunder Road, Thane West, Maharashtra 400607'),
      (42, 'DLR-1042', 'Hemant Soni',        'Marwar Home Appliances',             'Wholesaler',                 'Tier-2',           'dealer1042@revlog-mock.example', '+91-9810010042', '36 Sardarpura B Road, Jodhpur, Rajasthan 342003'),
      (43, 'DLR-1043', 'Revathi Prasad',     'Krishna Delta Electronics',          'Distributor',                'Tier-1',           'dealer1043@revlog-mock.example', '+91-9810010043', '74 Bandar Road, Labbipet, Vijayawada, Andhra Pradesh 520010'),
      (44, 'DLR-1044', 'Vivek Anand',        'Faridabad Industrial Mart',          'Authorized Service Partner', 'Enterprise',       'dealer1044@revlog-mock.example', '+91-9810010044', 'Plot 62, Sector 24 Industrial Area, Faridabad, Haryana 121005'),
      (45, 'DLR-1045', 'Madhuri Pawar',      'Aurangabad Electro Solutions',       'Retailer',                   'Tier-2',           'dealer1045@revlog-mock.example', '+91-9810010045', '19 Jalna Road, Cidco, Chhatrapati Sambhajinagar, MH 431003'),
      (46, 'DLR-1046', 'Debashish Roy',      'Agartala Modern Appliances',         'Franchise',                  'Regional Partner', 'dealer1046@revlog-mock.example', '+91-9810010046', '28 HG Basak Road, Agartala, Tripura 799001'),
      (47, 'DLR-1047', 'Chaitanya Bhatt',    'Rajkot Precision Durables',          'Wholesaler',                 'Tier-2',           'dealer1047@revlog-mock.example', '+91-9810010047', '83 Kalawad Road, Rajkot, Gujarat 360005'),
      (48, 'DLR-1048', 'Sonia Dsouza',       'Goa Coastal Living Tech',            'Retailer',                   'Key Account',      'dealer1048@revlog-mock.example', '+91-9810010048', '46 DB Marg, Panaji, Goa 403001'),
      (49, 'DLR-1049', 'Praveen Kumar',      'Hubballi Commercial Traders',        'Distributor',                'Tier-2',           'dealer1049@revlog-mock.example', '+91-9810010049', '59 Gokul Road, Hubballi, Karnataka 580030'),
      (50, 'DLR-1050', 'Aarti Bhardwaj',     'Ghaziabad Metro Appliances',         'Authorized Service Partner', 'Key Account',      'dealer1050@revlog-mock.example', '+91-9810010050', 'C-18 Indirapuram Habitat Centre, Ghaziabad, UP 201014')
    ) AS t(idx, code, name, company_name, business_type, customer_type, email, phone, address)
  LOOP
    INSERT INTO public.dealers (
      brand_id,
      code,
      name,
      company_name,
      business_type,
      customer_type,
      email,
      phone,
      address,
      region_id
    )
    VALUES (
      v_brand_id,
      v_rec.code,
      v_rec.name,
      v_rec.company_name,
      v_rec.business_type,
      v_rec.customer_type,
      lower(v_rec.email),
      v_rec.phone,
      v_rec.address,
      v_region_ids[((v_rec.idx - 1) % v_region_count) + 1]
    )
    ON CONFLICT DO NOTHING;

    GET DIAGNOSTICS v_row_count = ROW_COUNT;
    v_inserted_dealers := v_inserted_dealers + v_row_count;
  END LOOP;

  -- Advance dealer sequence so future auto-generated codes start cleanly after DLR-1050
  INSERT INTO public.brand_dealer_sequences (brand_id, last_seq)
  VALUES (v_brand_id, 1050)
  ON CONFLICT (brand_id) DO UPDATE
    SET last_seq = GREATEST(public.brand_dealer_sequences.last_seq, 1050);

  -- --------------------------------------------------------------------------
  -- 5. Seed 50 Mock Transporters (`TRN-1001` .. `TRN-1050`)
  --    Also provisions `app_users` (TRANSPORTER) + `user_brand_memberships`
  -- --------------------------------------------------------------------------
  FOR v_rec IN
    SELECT *
    FROM (VALUES
      (1,  'TRN-1001', 'SwiftHaul Express Logistics',      'transporter1001@revlog-mock.example', '+91-9820020001', '14ft Closed Container', true,  true,  4500),
      (2,  'TRN-1002', 'BlueLine Freight Carriers',        'transporter1002@revlog-mock.example', '+91-9820020002', '20ft Closed Container', true,  true,  7500),
      (3,  'TRN-1003', 'Deccan Surface Transport',         'transporter1003@revlog-mock.example', '+91-9820020003', '17ft Eicher Box',       true,  true,  5500),
      (4,  'TRN-1004', 'VayuRoad Cargo Solutions',         'transporter1004@revlog-mock.example', '+91-9820020004', '32ft Single Axle',      true,  true,  9000),
      (5,  'TRN-1005', 'ApexGrid Reverse Logistics',       'transporter1005@revlog-mock.example', '+91-9820020005', '14ft Closed Container', true,  true,  4000),
      (6,  'TRN-1006', 'Sahyadri Fleet Movers',            'transporter1006@revlog-mock.example', '+91-9820020006', 'Tata 407 Pickup',       true,  false, 2500),
      (7,  'TRN-1007', 'Eastern Corridor Logistics',       'transporter1007@revlog-mock.example', '+91-9820020007', '20ft Closed Container', true,  true,  7000),
      (8,  'TRN-1008', 'Southern Star Parcel & Cargo',     'transporter1008@revlog-mock.example', '+91-9820020008', '17ft Eicher Box',       true,  true,  5000),
      (9,  'TRN-1009', 'NorthGate Trucking Network',       'transporter1009@revlog-mock.example', '+91-9820020009', '32ft Multi Axle',       true,  true, 14000),
      (10, 'TRN-1010', 'RapidDock Distribution Co',        'transporter1010@revlog-mock.example', '+91-9820020010', 'Bolero Maxi Truck',     true,  false, 1500),
      (11, 'TRN-1011', 'SafeTransit Appliance Movers',     'transporter1011@revlog-mock.example', '+91-9820020011', '20ft Hydraulic Lift',   true,  true,  6500),
      (12, 'TRN-1012', 'MetroLink Hub & Spoke',            'transporter1012@revlog-mock.example', '+91-9820020012', '14ft Closed Container', true,  true,  4500),
      (13, 'TRN-1013', 'Indus Valley Freightways',         'transporter1013@revlog-mock.example', '+91-9820020013', '32ft Single Axle',      true,  true,  9000),
      (14, 'TRN-1014', 'Konkan Express Haulage',           'transporter1014@revlog-mock.example', '+91-9820020014', '17ft Eicher Box',       true,  true,  5500),
      (15, 'TRN-1015', 'Narmada Cargo Lines',              'transporter1015@revlog-mock.example', '+91-9820020015', '14ft Closed Container', true,  false, 4000),
      (16, 'TRN-1016', 'Cauvery Fast Freight',             'transporter1016@revlog-mock.example', '+91-9820020016', '20ft Closed Container', true,  true,  7500),
      (17, 'TRN-1017', 'Ganga Plains Logistics',           'transporter1017@revlog-mock.example', '+91-9820020017', '17ft Eicher Box',       true,  true,  5000),
      (18, 'TRN-1018', 'Aravalli Roadways Pvt Ltd',        'transporter1018@revlog-mock.example', '+91-9820020018', '32ft Single Axle',      true,  true,  9500),
      (19, 'TRN-1019', 'Brahmaputra Freight Connect',      'transporter1019@revlog-mock.example', '+91-9820020019', '14ft Closed Container', true,  true,  4200),
      (20, 'TRN-1020', 'Kalinga Coastal Carriers',         'transporter1020@revlog-mock.example', '+91-9820020020', '20ft Closed Container', true,  true,  7000),
      (21, 'TRN-1021', 'PrimeRoute Supply Chain',          'transporter1021@revlog-mock.example', '+91-9820020021', '32ft Multi Axle',       true,  true, 15000),
      (22, 'TRN-1022', 'OrbitWare Reverse Freight',        'transporter1022@revlog-mock.example', '+91-9820020022', '14ft Hydraulic Lift',   true,  true,  4500),
      (23, 'TRN-1023', 'Vindhya Express Movers',           'transporter1023@revlog-mock.example', '+91-9820020023', 'Tata 407 Pickup',       true,  false, 2500),
      (24, 'TRN-1024', 'Malabar Cargo Solutions',          'transporter1024@revlog-mock.example', '+91-9820020024', '17ft Eicher Box',       true,  true,  5500),
      (25, 'TRN-1025', 'Saurashtra Roadlines',             'transporter1025@revlog-mock.example', '+91-9820020025', '20ft Closed Container', true,  true,  7500),
      (26, 'TRN-1026', 'Sutlej Speed Transport',           'transporter1026@revlog-mock.example', '+91-9820020026', '14ft Closed Container', true,  true,  4500),
      (27, 'TRN-1027', 'Godavari Fleet Services',          'transporter1027@revlog-mock.example', '+91-9820020027', '17ft Eicher Box',       true,  false, 5000),
      (28, 'TRN-1028', 'Hooghly Riverfront Cargo',         'transporter1028@revlog-mock.example', '+91-9820020028', '20ft Closed Container', true,  true,  7000),
      (29, 'TRN-1029', 'Chambal Surface Logistics',        'transporter1029@revlog-mock.example', '+91-9820020029', '14ft Closed Container', true,  true,  4000),
      (30, 'TRN-1030', 'Coromandel Freight Systems',       'transporter1030@revlog-mock.example', '+91-9820020030', '32ft Single Axle',      true,  true,  9000),
      (31, 'TRN-1031', 'SkyBridge Road Express',           'transporter1031@revlog-mock.example', '+91-9820020031', '20ft Hydraulic Lift',   true,  true,  6800),
      (32, 'TRN-1032', 'RedWheel Distribution Fleet',      'transporter1032@revlog-mock.example', '+91-9820020032', '14ft Closed Container', true,  true,  4500),
      (33, 'TRN-1033', 'Zenith Heavy Haulage',             'transporter1033@revlog-mock.example', '+91-9820020033', '32ft Multi Axle',       true,  true, 14500),
      (34, 'TRN-1034', 'CitySprint Last-Mile Pickup',      'transporter1034@revlog-mock.example', '+91-9820020034', 'Bolero Maxi Truck',     true,  false, 1500),
      (35, 'TRN-1035', 'National Grid Freightways',        'transporter1035@revlog-mock.example', '+91-9820020035', '32ft Single Axle',      true,  true,  9000),
      (36, 'TRN-1036', 'TruTrack Logistics India',         'transporter1036@revlog-mock.example', '+91-9820020036', '20ft Closed Container', true,  true,  7500),
      (37, 'TRN-1037', 'ClearWay Cargo Movers',            'transporter1037@revlog-mock.example', '+91-9820020037', '17ft Eicher Box',       true,  true,  5500),
      (38, 'TRN-1038', 'OmniPort Surface Carriers',        'transporter1038@revlog-mock.example', '+91-9820020038', '14ft Closed Container', true,  true,  4500),
      (39, 'TRN-1039', 'PulseLine Reverse Couriers',       'transporter1039@revlog-mock.example', '+91-9820020039', 'Tata 407 Pickup',       true,  true,  2500),
      (40, 'TRN-1040', 'Horizon Freight Partners',         'transporter1040@revlog-mock.example', '+91-9820020040', '20ft Closed Container', true,  true,  7200),
      (41, 'TRN-1041', 'Vanguard Logistics Corp',          'transporter1041@revlog-mock.example', '+91-9820020041', '32ft Single Axle',      true,  true,  9200),
      (42, 'TRN-1042', 'SilverLine Express Cargo',         'transporter1042@revlog-mock.example', '+91-9820020042', '17ft Eicher Box',       true,  false, 5200),
      (43, 'TRN-1043', 'GreenMile EV Freight',             'transporter1043@revlog-mock.example', '+91-9820020043', 'EV 10ft Cargo Van',     true,  true,  2000),
      (44, 'TRN-1044', 'CrestView Transport Co',           'transporter1044@revlog-mock.example', '+91-9820020044', '14ft Closed Container', true,  true,  4400),
      (45, 'TRN-1045', 'AxisLink Cargo Network',           'transporter1045@revlog-mock.example', '+91-9820020045', '20ft Hydraulic Lift',   true,  true,  6600),
      (46, 'TRN-1046', 'IronClad Appliance Haulers',       'transporter1046@revlog-mock.example', '+91-9820020046', '32ft Multi Axle',       true,  true, 15000),
      (47, 'TRN-1047', 'RapidAxis Regional Movers',        'transporter1047@revlog-mock.example', '+91-9820020047', '17ft Eicher Box',       true,  true,  5400),
      (48, 'TRN-1048', 'AnchorPoint Freight Solutions',    'transporter1048@revlog-mock.example', '+91-9820020048', '20ft Closed Container', true,  true,  7400),
      (49, 'TRN-1049', 'PeakFlow Warehouse Shuttles',      'transporter1049@revlog-mock.example', '+91-9820020049', '14ft Closed Container', true,  false, 4200),
      (50, 'TRN-1050', 'RelayOne Pan-India Logistics',     'transporter1050@revlog-mock.example', '+91-9820020050', '32ft Single Axle',      true,  true,  9500)
    ) AS t(idx, code, name, email, phone, vehicle_type, pod_required, insurance_covered, max_payload_kg)
  LOOP
    -- Assign 1 to 3 distinct regions per transporter to exercise multi-region matching
    IF v_region_count = 1 THEN
      v_trn_regions := ARRAY[v_region_ids[1]];
    ELSIF v_region_count = 2 THEN
      IF v_rec.idx % 2 = 0 THEN
        v_trn_regions := ARRAY[v_region_ids[1], v_region_ids[2]];
      ELSE
        v_trn_regions := ARRAY[v_region_ids[((v_rec.idx - 1) % 2) + 1]];
      END IF;
    ELSE
      CASE (v_rec.idx % 3)
        WHEN 0 THEN
          v_trn_regions := ARRAY[
            v_region_ids[((v_rec.idx - 1) % v_region_count) + 1],
            v_region_ids[(v_rec.idx % v_region_count) + 1],
            v_region_ids[((v_rec.idx + 1) % v_region_count) + 1]
          ];
        WHEN 1 THEN
          v_trn_regions := ARRAY[
            v_region_ids[((v_rec.idx - 1) % v_region_count) + 1],
            v_region_ids[(v_rec.idx % v_region_count) + 1]
          ];
        ELSE
          v_trn_regions := ARRAY[
            v_region_ids[((v_rec.idx - 1) % v_region_count) + 1]
          ];
      END CASE;
    END IF;

    -- Provision external TRANSPORTER app_users account + APPROVED membership (mirrors provision_transporter_account)
    SELECT id INTO v_trn_user_id
    FROM public.app_users
    WHERE lower(email) = lower(v_rec.email);

    IF v_trn_user_id IS NULL THEN
      INSERT INTO public.app_users (email, full_name, phone, user_type)
      VALUES (lower(v_rec.email), v_rec.name, v_rec.phone, 'TRANSPORTER')
      ON CONFLICT DO NOTHING
      RETURNING id INTO v_trn_user_id;

      IF v_trn_user_id IS NULL THEN
        SELECT id INTO v_trn_user_id
        FROM public.app_users
        WHERE lower(email) = lower(v_rec.email);
      END IF;
    END IF;

    IF v_trn_user_id IS NOT NULL THEN
      INSERT INTO public.user_brand_memberships (
        user_id,
        brand_id,
        status,
        roles,
        is_brand_admin
      )
      VALUES (
        v_trn_user_id,
        v_brand_id,
        'APPROVED',
        '{}'::text[],
        false
      )
      ON CONFLICT (user_id, brand_id) DO NOTHING;
    END IF;

    INSERT INTO public.transporters (
      brand_id,
      code,
      name,
      region_ids,
      email,
      phone,
      requirements
    )
    VALUES (
      v_brand_id,
      v_rec.code,
      v_rec.name,
      v_trn_regions,
      lower(v_rec.email),
      v_rec.phone,
      jsonb_build_object(
        'vehicle_type',      v_rec.vehicle_type,
        'pod_required',      v_rec.pod_required,
        'insurance_covered', v_rec.insurance_covered,
        'max_payload_kg',    v_rec.max_payload_kg
      )
    )
    ON CONFLICT DO NOTHING;

    GET DIAGNOSTICS v_row_count = ROW_COUNT;
    v_inserted_transporters := v_inserted_transporters + v_row_count;
  END LOOP;

  -- Advance transporter sequence so future auto-generated codes start cleanly after TRN-1050
  INSERT INTO public.brand_transporter_sequences (brand_id, last_seq)
  VALUES (v_brand_id, 1050)
  ON CONFLICT (brand_id) DO UPDATE
    SET last_seq = GREATEST(public.brand_transporter_sequences.last_seq, 1050);

  RAISE NOTICE 'RevLog 2.0 Mock Seed Complete for Brand "%" (%): inserted % products, % dealers, % transporters.',
    v_brand_name, v_brand_id, v_inserted_products, v_inserted_dealers, v_inserted_transporters;
END;
$$;

COMMIT;
