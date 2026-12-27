# Crypto-advies voor Coinmerce: kort ontwerp

## Doel
Een app op iPhone en iPad die zegt wanneer kopen of verkopen op Coinmerce zinvol is.
De app adviseert nooit een verkoop die na kosten minder dan 2% boven de inleg oplevert.
Winst op iedere transactie is niet te garanderen: een verliespositie wordt vastgehouden.

## Aanpakken
1. Web-app op het beginscherm (gekozen): geen App Store of Mac nodig.
2. Native app: vereist Mac, Xcode en een Apple-ontwikkelaarsaccount.
Transacties: CSV-export van Coinmerce (gekozen, want niet zelf registreren).
Een openbare Coinmerce-API is niet gevonden.

## Regels
- Munten: BTC, ETH, XRP. Koersen: openbare EUR-markt van Bitvavo.
- Kosten: 0,25% per koop en per verkoop. De CSV bevat volgens CoinTracking geen kosten,
  dus die komen bovenop het bedrag (liever te voorzichtig).
- Kostprijs: gemiddelde per munt. Advies geldt voor de hele positie.
- Verkopen: koers, met 1% marge voor het prijsverschil met Coinmerce, haalt het doel.
  De app toont de minimale Coinmerce-prijs.
- Kopen: alleen zonder open positie, bij minstens 5% onder het 20-daags gemiddelde.
- Onvolledige historie (overboeking, ruil, onleesbare regel, meer verkocht dan gekocht):
  geen verkoopadvies voor die munt.
- Gegevens blijven op het apparaat.

## Open
De kolomnamen van de Coinmerce-export zijn niet bekend. De app herkent gangbare namen en
laat anders de kolommen kiezen. Een echt exportbestand is nodig om dit te bevestigen.
