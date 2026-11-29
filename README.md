# SunSu Ratapiirto

Selainpohjainen ratapiirto- ja reitinvalintatyökalu suunnistuksen livelähetyksiin ja ratavideoihin.

Suunnitelma ja ulkoasu on lyöty lukkoon ennen koodausta. Toteutus etenee vaiheittain.

## Kehitys

```bash
npm install
npm run dev      # kehityspalvelin osoitteessa http://localhost:5173
npm test         # testit
npm run build    # tuotantoversio kansioon dist/
```

Sovellus on tehty Chromelle. Tekniikka: Vite, TypeScript ja React.

### Maanmittauslaitoksen taustakartta

Pisteparikohdistuksen maastokartta ja ilmakuva tarvitsevat MML:n avoimen rajapinnan API-avaimen. Lisää se tiedostoon `.env.local` (ei mene versionhallintaan):

```
VITE_MML_API_KEY=oma-avain
```

Avaimen voi myös syöttää sovelluksessa kohdistusnäkymän MML-avain-painikkeesta. Ilman avainta taustakarttana on OpenStreetMap.
