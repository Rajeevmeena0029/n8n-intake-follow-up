# Deal Rewind chalane ka playbook

Northline Data ne Atlas Signals ke raw exports par prior written consent ki condition laga di. Ye **1 July 2027** se effective hai. Ab kis customer ka agreement dobara kholna chahiye? Demo ka jawab hai **Beacon Retail**. Uske agreement mein weekly CSV delivery likhi hai aur case file mein uske naam ka consent missing hai.

## Pehli baar khud chalao

Kisi ko seedha browser mein dikhana hai toh [public interactive demo](https://rajeevmeena0029.github.io/n8n-intake-follow-up/deal-rewind/) kholo. **Explore decisions** se evidence dekho. **Remove C’s consent** aur **Restore consent** se do saved runs compare hote hain. Apna amendment evaluate karne aur tickets save karne ke liye neeche wala local app chalao.

1. [GitHub repo](https://github.com/Rajeevmeena0029/n8n-intake-follow-up) par **Code → Download ZIP** use karo aur ZIP extract karo. Terminal ko extracted repo ke `deal-rewind` folder mein kholo, jahan `server.py` hai. Python 3.9 ya newer chahiye.
2. `python3 server.py` chalao. Terminal chalta rehne do aur browser mein [Deal Rewind](http://127.0.0.1:8765) kholo.
3. Fictional sample aur offline mode ke saath **Run impact review** chuno. Teenon decisions dekho, phir Beacon ka ticket kholo. **Copy ticket** se deal owner ke liye summary lo ya **Download report** se saare findings export karo. Offline run ke liye API key ki zaroorat nahi hai.
4. Wahi input dobara chalao. Beacon ka ticket ID compare karo. Same run dobara aane par pehle wala ticket reuse hona chahiye. Server band karne ke liye terminal mein Ctrl+C dabao.

| Customer | Source kholo | Finding kaise check karni hai |
| --- | --- | --- |
| A · Arbor Studio | ARB-SOW §3 | Dashboard charts only. Agli sentence raw records aur CSV files ko expressly exclude karti hai. Is amendment ke liye clear. |
| B · Beacon Retail | BCN-MSA §6.1 aur NLD-AM1 §2 | Underlying records ka weekly CSV promise hai. Northline ki permission ab zaroori hai. Supplied register mein Beacon ka grant nahi mila. Review ticket kholo. |
| C · Cedar Labs | CDR-SOW §2 aur NLD-CONSENT-07 §1 | Raw CSV ka promise hai. Northline ne Cedar ke naam par isi dataset aur isi delivery ke liye 15 June ko written consent diya. Sample grant mein expiry nahi hai. Is change ki effective date par clear. |

## Evidence badal kar tool ko test karo

[Sample case](../examples/sample.json) ki copy banao. Usmein `consents` ki value `[]` kar do. Dono CSV promises aur provider amendment bilkul waise hi rakho. **Case files → Import case (.json)** se copy kholo aur **Run impact review** dabao. Ab **Beacon aur Cedar** dono ke liye review dikhna chahiye. Arbor ka decision same rahega. **Restore sample** ke baad phir run karke dono results compare karo. Existing review ki resolution reviewer alag se record karta hai.

## Apne provider aur deals add karo

Ek case mein **ek provider, ek dataset aur ek amendment** rakho. Starting template ke liye sample JSON ki copy use karo. Har document ka woh hissa lo jisme scope, exclusions ya exceptions bhi dikhte hon. Neeche ke references ko apne signed records ke document IDs aur section numbers se replace karo.

| JSON field | Kya bharna hai |
| --- | --- |
| `provider_id`, `dataset` | Provider aur affected dataset ka consistent naam. Yehi values us provider ke consent record mein bhi use karo. |
| `previous_terms` | `id` mein previous version aur clause number, `text` mein us waqt ki export permission ka exact excerpt. |
| `amendment` | Naya document ID aur exact restriction. Effective date ka poora saal include karo. Date alag section mein hai toh woh line bhi excerpt mein rakho. |
| `deals` | Har relevant agreement ke liye unique `id`, customer ka naam aur `clause` ke andar `id` aur exact `text`. Sirf CSV keyword se shortlist karoge toh “underlying records” jaise promises miss ho sakte hain. |
| `consents` | Har grant ka `id`, `provider_id`, `customer_id` (deal ka ID), `dataset`, `status`, `signed_on`, `expires_on` aur exact `text`. Executed grant mein `status` ki value `signed` do. Dates `YYYY-MM-DD` mein do. Grant expressly open-ended ho toh `expires_on: null` use karo. |

**Roz ka example.** Monday ko amendment aaya. Provider register se old clause nikalo, phir account owner se affected dataset ke active agreements aur signed addenda mangwao. Agar sirf amendment badla hai, **Case files → Upload amendment (.txt)** se UTF-8 text kholo. Amendment reference check karke **Apply amendment** dabao. Provider, dataset, customer list ya exception register bhi badla hai toh complete case JSON import karo. Run se pehle input dekh lo. Finding sirf un agreements ko cover karti hai jo case mein include kiye gaye hain.

## Offline ya AI mode kab use karna hai

- **Offline** mein fixture ke supported clause patterns evaluate hote hain. Opening demo, repeat runs aur consent-removal test isi mode mein chalao. Unfamiliar wording aane par manual review expect karo.
- **AI** mode custom wording se old permission, new restriction, effective date, promises aur consent evidence extract karta hai. Iske liye server ke environment mein `OPENAI_API_KEY` set karke server restart karo. Model override ke liye `OPENAI_MODEL` use kar sakte ho. API key server ke paas rakho. Is mode mein submitted excerpts OpenAI ko jaate hain, isliye client documents wahi use karo jinke liye external processing authorized ho.
- Dono modes ka supported change hai **raw export pehle allowed tha, ab prior written consent chahiye**. Doosre change types, unclear dates ya ek hi deal ke overlapping grants human review mein jaate hain. “Clear” isi amendment ki effective date aur supplied documents ke scope mein samjho. Original signed copy, signer ki authority aur baad ki revocation reviewer verify kare.

Mac ke zsh terminal mein API key type karte waqt usse command history se bahar rakhne ke liye server ko Ctrl+C se band karo aur ye chalao. Prompt par apni key paste karke Enter dabao.

```zsh
read -rs "OPENAI_API_KEY?OpenAI API key: "
echo
export OPENAI_API_KEY
python3 server.py
```

Browser reload karke **AI extraction** select karo aur **Run impact review** dabao. Agar AI service error aaye toh key, model access aur connection check karo. Offline demo chalana ho toh dropdown mein **Offline replay** khud chuno.

## n8n ke through run

1. Local Deal Rewind server start rakho. n8n mein [deal-rewind.json](../workflows/deal-rewind.json) import karo aur **Run sample** se execute karo.
2. Execution mein dekho ki pehle analysis banta hai aur phir review decisions ke tickets save hote hain. Same sample mein Beacon ka ek persisted ticket milta hai.
3. Recurring intake ke liye Header Auth configure karo, workflow activate karo aur uske production webhook par case bhejo. JSON input, amendment file, base URL aur existing intake branch ki exact setup [n8n guide](n8n.md) mein hai.

## Review ticket milne ke baad

| Zimmedari | Kaam | Evidence ya outcome |
| --- | --- | --- |
| Legal ops / intake owner | Ticket ko deal owner do. Effective date aur agla scheduled export alag-alag note karo. Dono mein jo pehle action maangta hai uske hisaab se internal due date set karo. | Ticket ID, owner, internal due date aur next export date apne tracker mein darj karo. |
| Deal owner | Customer promise, provider restriction aur consent register ko original files se milao. Beacon ke liye weekly raw feed ka operational owner identify karo. | BCN-MSA §6.1 aur NLD-AM1 §2 ke saath grant search ka record. |
| Legal reviewer | Provider se scoped written permission maango ya customer ke saath alternate delivery agree karne ka route assess karo. Sales, operations aur counsel ke saath next export ka decision lo. | Executed grant, revised agreement ya approved operating instruction ka document ID. |
| Intake owner | Naye evidence ko case mein add karo. Dobara run karke latest finding verify karo aur pehle ticket ke saath link karo. | Assigned reviewer apne tracker mein resolution, date aur supporting document record kare. Expiring consent ke liye follow-up date rakho. |

[Local review queue](http://127.0.0.1:8765/queue) kholo. Disposition record karte waqt reviewer ka naam aur decision note do. Beacon ke liye sirf usi din resolve karo jab scoped provider grant, agreed contract change ya doosra approved disposition mil chuka ho. Note mein source ID do. Nayi information se decision badalta hai toh ticket reopen karo. Delivery rokna, contract amend karna aur customer ko email bhejna authorized team ke actions hain.

### Ticket close karne ki practice

Original sample ki fresh copy lo. Maan lo Northline ne 24 June ko Beacon ke liye bhi grant sign kar diya. Neeche wala **fictional training record** us copy ke `consents` array mein Cedar ke record ke baad add karo. Dono objects ke beech JSON comma rakho.

```json
{
  "id": "NLD-CONSENT-08 §1",
  "provider_id": "Northline Data",
  "customer_id": "B",
  "dataset": "Atlas Signals",
  "status": "signed",
  "signed_on": "2027-06-24",
  "expires_on": "2027-12-31",
  "text": "Northline Data grants written consent for Beacon Retail to receive raw CSV exports of Atlas Signals. Signed by Northline Data on 2027-06-24. This consent expires on 2027-12-31."
}
```

Updated copy import karke offline run chalao. Ab teenon deals clear honi chahiye aur is run mein review tickets ki count zero honi chahiye. Queue mein Beacon ka purana ticket ab bhi milta hai. Us par apna naam aur decision note likhkar resolve karo. Example note hai “NLD-CONSENT-08 §1 covers Beacon’s Atlas Signals raw CSV exports on 1 July 2027. Recheck before 31 December 2027.” Apne real tracker mein expiry se pehle follow-up alag se schedule karo.

## Ye bana kaise hai

1. **Input** ek case JSON hai. Ismein same dataset par provider ke dono versions, customer promises aur exceptions ek jagah aate hain.
2. **Extraction** old/new terms mein badlav aur customer ki entitlement identify karti hai. Offline path demo ke exact scenario ko replay karta hai. AI path free-text wording se findings aur supporting quotes nikalta hai.
3. **Decision** ke waqt restriction, deal aur effective date par applicable grant ek saath evaluate hote hain. Unsupported ya ambiguous evidence human-review route leta hai.
4. **Handoff** mein review ticket ke andar customer clause, provider restriction, date aur next action milte hain. Local SQLite duplicate deliveries ko handle karta hai. Browser aur n8n dono isi backend ka use karte hain.

Kisi interviewer ko dikhane ke liye [90-second walkthrough aur English pitch](DEMO.md) use karo.
