const KEY = 'zuko-player-token';

function loadPlayerToken() {
  const token = localStorage.getItem(KEY) ?? crypto.randomUUID();
  localStorage.setItem(KEY, token);
  return token;
}

// Tells this browser's avatar apart from the others. It is not a login.
export const playerToken = loadPlayerToken();
