// UI text in three display languages. Speech input is always open to any language.
export const LANGS = [
  { id: 'hi', label: 'हिंदी', sample: 'कल का हिसाब' },
  { id: 'hinglish', label: 'Hinglish', sample: 'Kal ka hisaab' },
  { id: 'en', label: 'English', sample: "Tomorrow's count" },
];

const T = {
  app_tag: ['बोलिए, हिसाब हो गया', 'Bas boliye, hisaab ho gaya', 'Just speak. The list updates.'],
  pick_lang: ['भाषा चुनें', 'Bhasha chuniye', 'Choose your language'],
  pick_lang_note: ['बोलने के लिए कोई भी भाषा चलेगी', 'Bolne ke liye koi bhi bhasha chalegi', 'You can speak in any language'],

  // auth
  login: ['लॉग इन', 'Login', 'Log in'],
  signup: ['नई रसोई', 'Nayi rasoi', 'New kitchen'],
  packer_join: ['पैकर', 'Packer', 'Packer'],
  phone: ['मोबाइल नंबर', 'Mobile number', 'Mobile number'],
  pin: ['6 अंकों का PIN', '6-digit PIN', '6-digit PIN'],
  kitchen_name: ['रसोई का नाम', 'Rasoi ka naam', 'Kitchen name'],
  create_kitchen: ['रसोई बनाइए', 'Rasoi banaiye', 'Create kitchen'],
  try_demo: ['डेमो रसोई देखें', 'Demo rasoi dekhiye', 'Try demo kitchen'],
  try_demo_note: ['बिना साइन-अप, नमूना ग्राहकों के साथ', 'Bina sign-up, sample customers ke saath', 'No sign-up, with sample customers'],
  forgot_pin: ['PIN भूल गए?', 'PIN bhool gaye?', 'Forgot PIN?'],
  recovery_code: ['रिकवरी कोड', 'Recovery code', 'Recovery code'],
  new_pin: ['नया PIN', 'Naya PIN', 'New PIN'],
  reset_pin: ['PIN बदलें', 'PIN badliye', 'Reset PIN'],
  owner_phone: ['आंटी का मोबाइल नंबर', 'Aunty ka mobile number', "Owner's mobile number"],
  invite_code: ['6 अंकों का कोड', '6-digit code', '6-digit code'],
  join: ['जुड़िए', 'Judiye', 'Join'],
  recovery_title: ['यह कोड संभाल कर रखें', 'Ye code sambhaal ke rakhiye', 'Keep this code safe'],
  recovery_note: ['PIN भूलने पर इसी से खुलेगा। अभी स्क्रीनशॉट ले लीजिए, यह दोबारा नहीं दिखेगा।', 'PIN bhoolne par isi se khulega. Abhi screenshot le lijiye, ye dobara nahi dikhega.', 'If you forget your PIN, this code gets you back in. Take a screenshot now. It will not be shown again.'],
  done: ['हो गया', 'Ho gaya', 'Done'],

  // nav
  nav_board: ['सूची', 'List', 'List'],
  nav_speak: ['बोलिए', 'Boliye', 'Speak'],
  nav_ledger: ['हिसाब', 'Hisaab', 'Ledger'],
  nav_customers: ['ग्राहक', 'Customers', 'Customers'],
  nav_more: ['और', 'Aur', 'More'],

  // board
  today: ['आज', 'Aaj', 'Today'],
  tomorrow: ['कल', 'Kal', 'Tomorrow'],
  day_after: ['परसों', 'Parson', 'Day after'],
  lunch: ['लंच', 'Lunch', 'Lunch'],
  dinner: ['डिनर', 'Dinner', 'Dinner'],
  dabba: ['डब्बा', 'dabba', 'dabba'],
  dabbe: ['डब्बे', 'dabbe', 'dabbas'],
  roti: ['रोटी', 'roti', 'roti'],
  extra_roti: ['एक्स्ट्रा रोटी', 'extra roti', 'extra roti'],
  cook_title: ['कितना बनाना है', 'Kitna banana hai', 'What to cook'],
  total_roti: ['कुल रोटी', 'Kul roti', 'Total roti'],
  to_pack: ['पैक करना बाकी', 'Pack karna baaki', 'Left to pack'],
  needs_check: ['जाँच करें', 'Check karo', 'Needs check'],
  needs_check_note: ['पैक होने के बाद बदला', 'Pack hone ke baad badla', 'Changed after packing'],
  packed: ['पैक', 'Packed', 'Packed'],
  pack: ['पैक किया', 'Pack kiya', 'Mark packed'],
  checked: ['देख लिया', 'Dekh liya', 'Checked'],
  changed: ['बदला', 'Badla', 'Changed'],
  no_meal: ['आज नहीं', 'Nahi jayega', 'Not going'],
  packed_earlier: ['पहले पैक हुआ था', 'Pehle pack hua tha', 'Packed earlier'],
  empty_board: ['इस दिन कोई डब्बा नहीं', 'Is din koi dabba nahi', 'No dabbas on this day'],
  sunao: ['सुनाओ', 'Sunao', 'Read aloud'],
  edit: ['बदलें', 'Badlo', 'Edit'],
  save: ['सेव करें', 'Save karo', 'Save'],
  cancel: ['रहने दो', 'Rehne do', 'Cancel'],

  // speak
  speak_title: ['बोलकर बदलाव बताइए', 'Bolke badlav bataiye', 'Say the change'],
  speak_hint: ['जैसे: "रोहित शर्मा का कल लंच कैंसल, नेहा को दो रोटी एक्स्ट्रा"', 'Jaise: "Rohit Sharma ka kal lunch cancel, Neha ko do roti extra"', 'e.g. "Cancel Rohit Sharma’s lunch tomorrow, two extra roti for Neha"'],
  tap_to_speak: ['बोलने के लिए दबाइए', 'Bolne ke liye dabaiye', 'Tap to speak'],
  tap_to_stop: ['रोकने के लिए दबाइए', 'Rokne ke liye dabaiye', 'Tap to stop'],
  listening: ['सुन रहे हैं…', 'Sun rahe hain…', 'Listening…'],
  transcribing: ['समझ रहे हैं…', 'Samajh rahe hain…', 'Understanding…'],
  voice_note: ['WhatsApp वॉइस नोट डालें', 'WhatsApp voice note daaliye', 'Add a WhatsApp voice note'],
  voice_note_hint: ['WhatsApp में वॉइस नोट दबाकर रखें, फिर Share, फिर DabbaDesk', 'WhatsApp mein voice note daba ke rakhiye, phir Share, phir DabbaDesk', 'In WhatsApp, long-press a voice note, tap Share, then DabbaDesk'],
  type_instead: ['या यहाँ लिखिए', 'Ya yahan likhiye', 'Or type it here'],
  understand: ['समझो', 'Samjho', 'Understand'],
  key_not_set_stt: ['आवाज़ से लिखने वाली Sarvam सर्विस चालू नहीं है। फ़ोन का माइक या नीचे लिखना चलेगा।', 'Awaaz se likhne wali Sarvam service chalu nahi hai. Phone ka mic ya neeche likhna chalega.', "Sarvam voice transcription is off. Your phone's mic or typing below still work."],
  voice_note_needs_key: ['वॉइस नोट के लिए Sarvam सर्विस चाहिए, जो अभी बंद है। नीचे नमूना नोट देखिए।', 'Voice note ke liye Sarvam service chahiye, jo abhi band hai. Neeche namoona note dekhiye.', 'Voice notes need the Sarvam service, which is off here. Try the sample notes below.'],
  key_not_set_parser: ['AI चाबी नहीं लगी, सीधे नियमों से समझ रहे हैं', 'AI key set nahi, simple rules se samajh rahe hain', 'AI key not set, so the built-in rule parser is used'],
  no_mic: ['इस फ़ोन पर माइक नहीं चल रहा, लिखकर बताइए', 'Is phone par mic nahi chal raha, likh ke bataiye', 'Microphone not available. Please type.'],
  recent: ['हाल के बदलाव', 'Haal ke badlav', 'Recent changes'],

  // change card
  heard: ['सुना', 'Suna', 'We heard'],
  reparse: ['दोबारा समझो', 'Dobara samjho', 'Understand again'],
  who: ['किसका मैसेज है?', 'Kiska message hai?', 'Who is this from?'],
  which_one: ['कौन सा?', 'Kaun sa?', 'Which one?'],
  not_in_list: ['आपकी सूची में नहीं है। कौन है?', 'aapki list mein nahi hai. Kaun hai?', 'is not on your list. Who is it?'],
  pick_customer: ['ग्राहक चुनिए', 'Customer chuniye', 'Choose customer'],
  when: ['कब', 'Kab', 'When'],
  to: ['से', 'se', 'to'],
  confirm: ['पक्का करें', 'Pakka karo', 'Confirm'],
  saved: ['सेव हो गया', 'Save ho gaya', 'Saved'],
  nothing_changed: ['कुछ नहीं बदला', 'Kuch nahi badla', 'Nothing changed'],
  undo: ['वापस लो', 'Wapas lo', 'Undo'],
  undone: ['वापस ले लिया', 'Wapas le liya', 'Taken back'],
  undo_moved: ['इसके बाद फिर बदला गया, इसलिए कुछ नहीं बदला। सुधार बोल दीजिए।', 'Iske baad phir badla gaya, isliye kuch nahi badla. Sudhaar bol dijiye.', 'It was changed again since, so nothing was taken back. Please say the correction.'],
  no_change_msg: ['इसमें कोई बदलाव नहीं है', 'Isme koi badlav nahi hai', 'This message has no change to make'],
  q_correction: ['बात बीच में बदली लगी ("नहीं नहीं", "मत करना")। एक बार में सीधा बोलिए।', 'Baat beech mein badli lagi ("nahi nahi", "mat karna"). Ek baar mein seedha boliye.', 'It sounded like the message changed midway ("no no", "don\'t"). Please say it once, plainly.'],
  q_question: ['यह सवाल या पुरानी बात लगी। क्या बदलना है, सीधा बोलिए।', 'Yeh sawaal ya purani baat lagi. Kya badalna hai, seedha boliye.', 'That sounded like a question or something past. Say what should change.'],
  q_unsure: ['"शायद / अगर" वाली बात सेव नहीं करते। पक्का होने पर बोलिए।', '"Shayad / agar" wali baat save nahi karte. Pakka hone par boliye.', 'We don\'t save "maybe / if". Say it when it\'s sure.'],
  q_date: ['यह तारीख समझ नहीं आई। "कल", "परसों" या दिन का नाम बोलिए, या ऊपर तारीख चुनिए।', 'Yeh tarikh samajh nahi aayi. "Kal", "parson" ya din ka naam boliye.', 'Couldn\'t read that date. Say "tomorrow", "day after", or a weekday.'],
  q_two_names: ['एक साथ दो नाम आए। हर ग्राहक के लिए अलग से बोलिए।', 'Ek saath do naam aaye. Har customer ke liye alag se boliye.', 'Two names came together. Please say it for each customer separately.'],
  already: ['पहले से', 'pehle se', 'already'],
  err_bad_invite: ['यह कोड गलत है या पुराना हो गया। नया कोड माँगिए।', 'Yeh code galat hai ya purana ho gaya. Naya code maangiye.', 'This code is wrong or has expired. Ask for a new one.'],
  err_bad_login: ['फ़ोन नंबर या PIN गलत है।', 'Phone number ya PIN galat hai.', 'Phone number or PIN is wrong.'],
  err_locked: ['बहुत बार गलत हुआ। 15 मिनट बाद कोशिश कीजिए।', 'Bahut baar galat hua. 15 minute baad koshish kijiye.', 'Too many wrong tries. Please wait 15 minutes.'],
  q_plan: ['यह हमेशा का बदलाव लगा। ग्राहक की लिस्ट में जाकर उनका प्लान बदलिए।', 'Yeh hamesha ka badlav laga. Customers mein jaakar unka plan badliye.', 'That sounds like a permanent change. Change their plan under Customers.'],
  q_who: ['किसके लिए है, यह साफ़ नहीं हुआ।', 'Kiske liye hai, yeh saaf nahi hua.', 'Not clear who this is for.'],
  q_item: ['किस चीज़ के साथ क्या करना है, साफ़ नहीं हुआ। जैसे: "चावल मत भेजना"।', 'Kis cheez ke saath kya karna hai, saaf nahi hua. Jaise: "chawal mat bhejna".', 'Not clear what to do with which item. For example: "no rice".'],
  unclear_msg: ['साफ़ नहीं समझ आया। कितना और किसका? ऊपर लिखा ठीक कीजिए या दोबारा बोलिए।', 'Saaf samajh nahi aaya. Kitna aur kiska? Upar likha theek kijiye ya dobara boliye.', 'Not clear enough. Whose, and how much? Fix the text above or speak again.'],
  will_flag: ['यह डब्बा पैक हो चुका है, पैकर को "जाँच करें" दिखेगा', 'Ye dabba pack ho chuka hai, packer ko "Check karo" dikhega', 'Already packed. The packer will see "Needs check".'],
  issue_date: ['तारीख चुनिए', 'Date chuniye', 'Choose a date'],
  issue_meal: ['लंच या डिनर चुनिए', 'Lunch ya dinner chuniye', 'Choose lunch or dinner'],
  issue_quantity: ['कितना, साफ़ नहीं', 'Kitna, saaf nahi', 'Quantity unclear'],
  issue_below_zero: ['एक्स्ट्रा रोटी 0 से कम नहीं हो सकती', 'Extra roti 0 se kam nahi ho sakti', 'Extra roti cannot go below 0'],
  new_customer: ['नया ग्राहक', 'Naya customer', 'New customer'],
  name: ['नाम', 'Naam', 'Name'],
  price_per_meal: ['एक खाने का दाम (₹)', 'Ek khane ka daam (₹)', 'Price per meal (₹)'],
  price_missing: ['दाम नहीं बताया, भरिए', 'Daam nahi bataya, bhariye', 'Price not said. Please fill it in.'],
  parser_used: ['समझा', 'Samjha', 'Parsed by'],

  // ops
  op_cancel: ['बंद', 'band', 'cancel'],
  op_set: ['डब्बे कर दो', 'dabbe karo', 'set dabbas to'],
  op_default: ['फिर से शुरू', 'phir se shuru', 'resume'],
  op_extra_add: ['रोटी जोड़ो', 'roti jodo', 'add roti'],
  op_extra_less: ['रोटी कम', 'roti kam', 'fewer roti'],
  op_extra_set: ['कुल एक्स्ट्रा रोटी', 'total extra roti', 'total extra roti'],

  // ledger
  ledger_title: ['महीने का हिसाब', 'Mahine ka hisaab', 'Monthly ledger'],
  skipped: ['छूटे खाने', 'Chhoote khane', 'Skipped meals'],
  added: ['ज़्यादा खाने', 'Zyada khane', 'Extra meals'],
  adjustment: ['कटौती / जोड़', 'Katauti / jod', 'Adjustment'],
  bill: ['बिल', 'Bill', 'Bill'],
  total: ['कुल', 'Kul', 'Total'],
  ledger_note: ['सिर्फ़ हिसाब है, कोई पेमेंट नहीं लिया जाता', 'Sirf hisaab hai, koi payment nahi liya jaata', 'Record only. No payments are taken.'],

  // customers
  add_customer: ['ग्राहक जोड़ें', 'Customer jodo', 'Add customer'],
  add_by_voice: ['बोलकर जोड़ें', 'Bolke jodo', 'Add by voice'],
  add_by_voice_hint: ['"नया customer अमित, लंच और डिनर, एक रोटी एक्स्ट्रा, अस्सी रुपये"', '"Naya customer Amit, lunch aur dinner, ek roti extra, assi rupaye"', '"New customer Amit, lunch and dinner, one extra roti, 80 rupees"'],
  import_contacts: ['कॉन्टैक्ट से जोड़ें', 'Contacts se jodo', 'Import from contacts'],
  import_contacts_na: ['कॉन्टैक्ट इम्पोर्ट सिर्फ़ Android Chrome में', 'Contact import sirf Android Chrome mein', 'Contact import works on Android Chrome'],
  remove: ['हटाओ', 'Hatao', 'Remove'],
  per_meal: ['प्रति खाना', 'per meal', 'per meal'],

  // more
  settings: ['सेटिंग', 'Setting', 'Settings'],
  language: ['भाषा', 'Bhasha', 'Language'],
  roti_per_dabba: ['एक डब्बे में रोटी', 'Ek dabbe mein roti', 'Roti per dabba'],
  packers: ['पैकर', 'Packers', 'Packers'],
  add_packer: ['पैकर जोड़ो', 'Packer jodo', 'Add packer'],
  packer_name: ['पैकर का नाम', 'Packer ka naam', 'Packer name'],
  make_code: ['कोड बनाओ', 'Code banao', 'Create code'],
  code_valid: ['15 मिनट तक चलेगा, एक बार', '15 minute tak chalega, ek baar', 'Valid once, for 15 minutes'],
  send_whatsapp: ['WhatsApp पर भेजो', 'WhatsApp par bhejo', 'Send on WhatsApp'],
  history: ['पूरा इतिहास', 'Poora itihaas', 'Full history'],
  logout: ['लॉग आउट', 'Logout', 'Log out'],
  demo_badge: ['डेमो', 'Demo', 'Demo'],
  live: ['लाइव', 'Live', 'Live'],
  prev_month: ['पिछला महीना', 'Pichhla mahina', 'Previous month'],
  next_month: ['अगला महीना', 'Agla mahina', 'Next month'],
  find_name: ['नाम ढूँढिए', 'Naam dhoondhiye', 'Find a name'],
  find_none: ['इस नाम का कोई नहीं मिला', 'Is naam ka koi nahi mila', 'No one with that name'],
  demo_reset: ['नया डेमो शुरू करें', 'Naya demo shuru karo', 'Start a fresh demo'],
  demo_reset_q: ['सारे बदलाव मिटाकर नया डेमो शुरू करें?', 'Saare badlav mita ke naya demo shuru karein?', 'Clear all changes and start a fresh demo?'],
  note: ['नोट', 'Note', 'Note'],
  note_ph: ['जैसे: चावल नहीं, कम तीखा', 'Jaise: chawal nahi, kam teekha', 'e.g. no rice, less spicy'],
  note_removed: ['नोट हटाया', 'Note hataya', 'Note removed'],
  always: ['हमेशा', 'Hamesha', 'Always'],
  always_note: ['हमेशा का नोट', 'Hamesha ka note', 'Standing note'],
  always_note_ph: ['जैसे: जैन, प्याज़ नहीं', 'Jaise: Jain, pyaaz nahi', 'e.g. Jain, no onion'],
  issue_no_dabba: ['इस दिन इस खाने का डब्बा नहीं जाता, नोट किस पर लगाएँ?', 'Is din is khane ka dabba nahi jaata. Note kis par lagayein?', 'No dabba goes for this meal that day, so the note has nothing to attach to.'],
  issue_note: ['नोट खाली है', 'Note khali hai', 'The note is empty'],
  dabba_extra: ['डब्बा एक्स्ट्रा', 'dabba extra', 'extra dabba'],
  issue_not_taken: ['ये खाना इनके प्लान में नहीं है, बंद करने को कुछ नहीं', 'Ye khana inke plan mein nahi hai, band karne ko kuch nahi', 'They don\'t take this meal, so there is nothing to cancel'],
  issue_not_in_plan_add: ['इस खाने का डब्बा इनके प्लान में नहीं है। ग्राहक सूची में प्लान बदलें', 'Is khane ka dabba inke plan mein nahi hai. Customers mein plan badlein', 'This meal is not in their plan. Change the plan in Customers'],
  op_total: ['कुल', 'Kul', 'Total'],
  roti_price: ['एक्स्ट्रा रोटी का दाम', 'Extra roti ka daam', 'Price per extra roti'],
  roti_price_note: ['ग्राहक की आम रोटी से ज़्यादा रोटी हिसाब में जुड़ती हैं। कम रोटी पर पैसे नहीं घटते।', 'Customer ki aam roti se zyada roti hisaab mein judti hain. Kam roti par paise nahi ghat-te.', 'Roti above a customer\'s usual count are added to the bill. Fewer roti are not refunded.'],
  changes_word: ['बदलाव', 'badlav', 'changes'],
  extra_word: ['एक्स्ट्रा', 'extra', 'extra'],
  no_packers: ['अभी कोई पैकर नहीं। नीचे नाम लिखकर कोड बनाइए।', 'Abhi koi packer nahi. Neeche naam likh ke code banaiye.', 'No packers yet. Type a name below to make a code.'],
  note_said: ['वॉइस नोट में', 'Voice note mein', 'In the voice note'],
  sample_notes: ['नमूना वॉइस नोट', 'Namoona voice notes', 'Sample voice notes'],
  sample_hint: ['डेमो के लिए लिखे हुए। दबाकर देखिए ऐप क्या समझता है।', 'Demo ke liye likhe hue. Dabaiye aur dekhiye app kya samajhta hai.', 'Written for the demo. Tap one to see what the app understands.'],
  sample_label: ['नमूना', 'Namoona', 'Sample'],
  unknown_number: ['अनजान नंबर', 'Anjaan number', 'Unknown number'],
  via_rules: ['बिना AI के समझा', 'Bina AI ke samjha', 'Understood without AI'],
  via_rules_fallback: ['AI नहीं मिला, बिना AI के समझा', 'AI nahi mila, bina AI ke samjha', 'AI unavailable, understood without AI'],
  via_ai: ['AI ने समझा', 'AI ne samjha', 'Understood by AI'],
  demo_note: ['यह डेमो रसोई 24 घंटे में मिट जाएगी', 'Ye demo rasoi 24 ghante mein mit jayegi', 'This demo kitchen is deleted after 24 hours'],
  offline: ['इंटरनेट नहीं है। आख़िरी सूची दिख रही है, बदलाव बंद', 'Internet nahi hai. Aakhri list dikh rahi hai, badlav band', 'Offline. Showing the last list, changes paused.'],
  updated: ['अपडेट', 'Updated', 'Updated'],
  error: ['कुछ गड़बड़ हुई', 'Kuch gadbad hui', 'Something went wrong'],
  shared_received: ['वॉइस नोट मिला, समझ रहे हैं', 'Voice note mila, samajh rahe hain', 'Voice note received, understanding it'],
  packer_mode: ['पैकिंग', 'Packing', 'Packing'],

  // v2 design
  good_morning: ['सुप्रभात', 'Shubh prabhat', 'Good morning'],
  good_afternoon: ['नमस्ते', 'Namaste', 'Good afternoon'],
  good_evening: ['शुभ संध्या', 'Shubh sandhya', 'Good evening'],
  hero_in: ['में', 'mein', ''],
  hero_dabbe: ['डब्बे', 'dabbe', 'dabbas'],
  roti_banani: ['इस खाने की रोटी', 'Is khane ki roti', 'Roti for this meal'],
  day_dabbe: ['इस दिन के डब्बे', 'Is din ke dabbe', 'Dabbas for this day'],
  changes_tab: ['बदलाव', 'Badlav', 'Changes'],
  all_tab: ['सभी', 'Sabhi', 'All'],
  no_changes: ['इस दिन कोई बदलाव नहीं', 'Is din koi badlav nahi', 'No changes for this day'],
  to_pack_left: ['पैक करना बाकी', 'Pack karna baaki', 'Left to pack'],
  of_dabbe: ['डब्बों में से', 'dabbon mein se', 'dabbas'],
  take_out: [' का डब्बा निकालो', ' ka dabba nikaalo', ': take this dabba out'],
  recheck: [' का डब्बा दोबारा देखो', ' ka dabba dobara dekho', ': recheck this dabba'],
  done_btn: ['हो गया', 'Ho gaya', 'Done'],
  yes_confirm: ['हाँ, पक्का', 'Haan, pakka', 'Yes, confirm'],
  no_btn: ['नहीं', 'Nahin', 'No'],
  you_said: ['आपने बोला', 'Aapne bola', 'You said'],
  you_typed: ['आपने लिखा', 'Aapne likha', 'You typed'],
  change_it: ['बदलो', 'Badlo', 'Change'],
  all_packed: ['सब पैक हो गया', 'Sab pack ho gaya', 'All packed'],
  this_month: ['इस महीने', 'Is mahine', 'This month'],
  month_adjust: ['इस महीने का कुल हिसाब (+/−)', 'Is mahine ka kul hisaab (+/−)', "This month's net adjustment"],
  skipped_short: ['छूटे', 'chhoote', 'skipped'],
  tap_speak_long: ['दबाइए और बोलिए', 'Dabaiye aur boliye', 'Tap and speak'],
  speak_now: ['बोलिए…', 'Boliye…', 'Speak now…'],
  stop: ['रुको', 'Ruko', 'Stop'],
  or: ['या', 'ya', 'or'],
  back: ['वापस', 'Wapas', 'Back'],
  profile: ['रसोई', 'Rasoi', 'Kitchen'],
  welcome_title: ['बस बोलिए। हिसाब हो गया।', 'Bas boliye. Hisaab ho gaya.', 'Just speak. The list updates.'],
  welcome_sub: ['टिफ़िन का हर बदलाव बोलिए या WhatsApp वॉइस नोट भेजिए, कल की गिनती तैयार।', 'Tiffin ka har badlav boliye ya WhatsApp voice note bhejiye, kal ki ginti taiyaar.', "Say each tiffin change or forward a WhatsApp voice note. Tomorrow's count updates."],
  first_title: ['पहले अपने ग्राहक जोड़िए', 'Pehle apne customers jodiye', 'First, add your customers'],
  first_sub: ['हर ग्राहक के लिए एक बार बोलिए: नाम, लंच/डिनर, रोटी और दाम। फिर रोज़ के बदलाव बस बोलकर।', 'Har customer ke liye ek baar boliye: naam, lunch/dinner, roti aur daam. Phir roz ke badlav bas bolkar.', 'Say each customer once: name, lunch/dinner, roti and price. After that, say the daily changes.'],
  login_title: ['अपनी रसोई खोलिए', 'Apni rasoi kholiye', 'Open your kitchen'],
};

const IDX = { hi: 0, hinglish: 1, en: 2 };
let current = 'hinglish';
export function setLang(lang) { current = IDX[lang] !== undefined ? lang : 'hinglish'; document.documentElement.lang = current === 'en' ? 'en' : 'hi'; }
export function lang() { return current; }
export function t(key) { return T[key]?.[IDX[current]] ?? key; }

const WD = [
  ['रविवार', 'Ravivaar', 'Sunday'], ['सोमवार', 'Somvaar', 'Monday'], ['मंगलवार', 'Mangalvaar', 'Tuesday'],
  ['बुधवार', 'Budhvaar', 'Wednesday'], ['गुरुवार', 'Guruvaar', 'Thursday'], ['शुक्रवार', 'Shukravaar', 'Friday'], ['शनिवार', 'Shanivaar', 'Saturday'],
];
const MON_EN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MON_HI = ['जनवरी', 'फ़रवरी', 'मार्च', 'अप्रैल', 'मई', 'जून', 'जुलाई', 'अगस्त', 'सितंबर', 'अक्टूबर', 'नवंबर', 'दिसंबर'];
const mon = (i) => (current === 'hi' ? MON_HI : MON_EN)[i];

function diffDays(a, b) { return Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86400000); }

// "कल · शनिवार 29 Nov"
export function dateWords(date, today) {
  const d = new Date(`${date}T12:00:00Z`);
  const rel = { 0: t('today'), 1: t('tomorrow'), 2: t('day_after') }[diffDays(today, date)];
  const core = `${WD[d.getUTCDay()][IDX[current]]} ${d.getUTCDate()} ${mon(d.getUTCMonth())}`;
  return rel ? `${rel} · ${core}` : core;
}
export function shortDate(date) {
  const d = new Date(`${date}T12:00:00Z`);
  return `${d.getUTCDate()} ${mon(d.getUTCMonth())}`;
}
export function mealName(meal) { return t(meal); }
export function dabbaCount(n) { return `${n} ${n === 1 ? t('dabba') : t('dabbe')}`; }
