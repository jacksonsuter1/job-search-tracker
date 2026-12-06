const sdkRoot = 'https://www.gstatic.com/firebasejs/13.4.0/';
const config = {
  apiKey: 'AIzaSyAateDIbL8mIiRE3B58uhapBVHfdWEJw1A',
  authDomain: 'job-search-tracker-db4e9.firebaseapp.com',
  projectId: 'job-search-tracker-db4e9',
  appId: '1:786916585638:web:448060927f5f0e6162c467'
};

export async function connectCloud() {
  const [firebase, authSdk, store] = await Promise.all([
    import(sdkRoot + 'firebase-app.js'),
    import(sdkRoot + 'firebase-auth.js'),
    import(sdkRoot + 'firebase-firestore.js')
  ]);
  const app = firebase.initializeApp(config);
  const auth = authSdk.getAuth(app);
  const database = store.getFirestore(app);
  return {
    observeUser: listener => authSdk.onAuthStateChanged(auth, listener),
    async signIn(remember) {
      await authSdk.setPersistence(auth, remember ? authSdk.browserLocalPersistence : authSdk.browserSessionPersistence);
      const provider = new authSdk.GoogleAuthProvider();
      provider.setCustomParameters({prompt: 'select_account'});
      await authSdk.signInWithPopup(auth, provider);
    },
    signOut: () => authSdk.signOut(auth),
    watch(user, receive, error) {
      const records = store.collection(database, 'trackers', user.uid, 'applications');
      return store.onSnapshot(records, {includeMetadataChanges:true}, snapshot => {
        receive(snapshot.docs.map(doc => doc.data().record), snapshot.metadata.fromCache);
      }, error);
    },
    commit(user, updates, matches) {
      if (auth.currentUser?.uid !== user.uid) throw Error('Sign in again to save changes.');
      const records = store.collection(database, 'trackers', user.uid, 'applications');
      return store.runTransaction(database, async transaction => {
        const refs = updates.map(({record}) => store.doc(records, 'job-' + encodeURIComponent(record.id)));
        const current = await Promise.all(refs.map(ref => transaction.get(ref)));
        for (const [index, snapshot] of current.entries()) {
          if (!matches(snapshot.data()?.record, updates[index].previous)) {
            throw Error('An application changed on another device. Reopen it or review the import again before saving.');
          }
        }
        for (const [index, {record}] of updates.entries()) transaction.set(refs[index], {record});
      });
    }
  };
}
