export function getLandingDestinations(user, verified) {
  return {
    create: verified ? '/groups/new' : user ? '/verify?next=create' : '/register?next=create',
    join: user && !verified ? '/verify?next=join' : '/join',
  }
}
