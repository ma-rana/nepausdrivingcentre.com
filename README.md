# nepausdrivingcentre.com

The code of the driving school system. All documents are in `../nepausdrivingcentre-template`: start
with its `START_HERE.md`.

```
npm install
npm run setup        # .env, a local PostgreSQL on port 5434, tables, two test schools
npm run dev          # API on 4300, portals on 3400, worker
npm run dev:phone    # the same, plus the app; scan the code with Expo Go on the same Wi-Fi
npm test             # every test
npm run db:stop      # stop the local PostgreSQL
```
