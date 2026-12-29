import { TEAMS } from '../livery/teams';
import type { CarView } from './car-view';

let started = false;

/** One card per team, each with a picture of the 3D car in that team's colours. */
export async function showTeams(car: CarView) {
  if (started) return;
  started = true;
  const list = document.getElementById('team-list')!;
  const cards = TEAMS.map((team) => {
    const link = document.createElement('a');
    link.href = `#car/${team.id}`;
    link.style.setProperty('--from', team.card[0]);
    link.style.setProperty('--to', team.card[1]);
    const name = document.createElement('h2');
    name.textContent = team.name;
    const drivers = document.createElement('p');
    for (const full of team.drivers) {
      const [first, ...last] = full.split(' ');
      const who = document.createElement('span');
      const surname = document.createElement('b');
      surname.textContent = last.join(' ');
      who.append(`${first} `, surname);
      drivers.append(who);
    }
    const picture = document.createElement('canvas');
    picture.width = 1200;
    picture.height = 330;
    picture.setAttribute('aria-hidden', 'true');
    link.append(name, drivers, picture);
    const item = document.createElement('li');
    item.append(link);
    list.append(item);
    return { team, picture };
  });
  const page = document.getElementById('teams')!;
  for (const { team, picture } of cards) {
    // One at a time, with a pause so the page stays responsive.
    await new Promise((next) => setTimeout(next, 0));
    // The car is needed elsewhere while another page is open, so carry on when this one is back.
    while (page.hidden) await new Promise((next) => window.addEventListener('hashchange', next, { once: true }));
    await car.picture(team, picture);
    picture.classList.add('ready');
  }
}
