# Contribuții

## Dezvoltare locală

1. Instalează Node.js 22.12 sau mai nou.
2. Rulează scriptul de setup potrivit sistemului.
3. Pornește aplicația cu `npm run dev`.
4. Înainte de pull request rulează:

```bash
npm run doctor
npm run check
```

Nu include în commit directoarele `.runtime`, `downloads`, `dist` sau `node_modules`.

## Pull request

- păstrează serverul legat exclusiv de `127.0.0.1`;
- validează URL-urile pe backend, nu doar în interfață;
- nu adăuga citirea automată a cookie-urilor sau sesiunilor browserului;
- testează interfața la 375 px, 768 px și 1440 px când modifici CSS-ul;
- descrie verificările efectuate și limitările care nu au putut fi testate.

Folosește aplicația și datele de test numai cu materiale proprii, licențiate sau autorizate.
